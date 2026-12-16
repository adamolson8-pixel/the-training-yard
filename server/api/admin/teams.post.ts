import { serverSupabaseServiceRole } from '#supabase/server'
import { requireAdmin } from '../../utils/auth'
import { recordAdminAction } from '../../utils/adminAudit'
import { stripeClient } from '../../utils/stripeVerify'
import { normalizeCode } from '../../utils/teamMembership'
import { createTeamOwnerAccount } from '../../utils/teamOwner'
import { participantWaiverCurrent, sendParticipantWaiverRequest } from '../../utils/teamWaiverRequest'

export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const body = await readBody(event)
  const action = String(body.action || '')
  const supabase = serverSupabaseServiceRole(event)

  if (action === 'create-team') {
    const name = String(body.name || '').trim()
    if (name.length < 2) throw createError({ statusCode: 400, statusMessage: 'Team name is required.' })
    let ownerId = String(body.owner_id || '')
    const notes: string[] = []
    if (body.owner_mode === 'new') {
      // Admin is setting up the owner's login along with the team
      const created = await createTeamOwnerAccount(supabase, event, admin.id, {
        fullName: String(body.owner_full_name || '').trim(),
        email: String(body.owner_email || '').trim().toLowerCase(),
        phone: String(body.owner_phone || '').trim(),
        sendSetupEmail: body.send_owner_invite !== false,
        teamName: name,
      })
      ownerId = created.userId
      notes.push(created.note)
    }
    if (!ownerId) throw createError({ statusCode: 400, statusMessage: 'Choose an owner account or add a new one.' })
    const { data: owner } = await (supabase as any).from('profiles').select('id,email,full_name').eq('id', ownerId).maybeSingle()
    if (!owner) throw createError({ statusCode: 404, statusMessage: 'Owner account not found.' })
    const { data: team, error } = await (supabase as any).from('teams').insert({
      name, organization_name: String(body.organization_name || '').trim() || null,
      sport: String(body.sport || '').trim() || null, age_group: String(body.age_group || '').trim() || null,
      created_by: ownerId,
    }).select('*').single()
    if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to create the team.' })
    await (supabase as any).from('team_members').insert({
      team_id: team.id, user_id: owner.id, email: owner.email, full_name: owner.full_name, role: 'owner', status: 'active',
    })
    await recordAdminAction(supabase, admin.id, 'team.created', 'team', team.id, { owner_id: ownerId })
    return { success: true, team, ...(notes.length ? { notice: `Team created. ${notes.join(' ')}` } : {}) }
  }

  const teamId = String(body.team_id || '')
  const { data: team } = await (supabase as any).from('teams').select('id,name,created_by').eq('id', teamId).maybeSingle()
  if (!team) throw createError({ statusCode: 404, statusMessage: 'Team not found.' })

  if (action === 'add-participant') {
    const fullName = String(body.full_name || '').trim()
    if (fullName.length < 2) throw createError({ statusCode: 400, statusMessage: 'Participant name is required.' })
    const { data, error } = await (supabase as any).from('team_participants').insert({
      team_id: teamId, full_name: fullName, date_of_birth: body.date_of_birth || null,
      guardian_name: String(body.guardian_name || '').trim() || null,
      guardian_email: String(body.guardian_email || '').trim().toLowerCase() || null,
      guardian_relationship: String(body.guardian_relationship || '').trim() || null,
    }).select('*').single()
    if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to add the participant.' })
    await recordAdminAction(supabase, admin.id, 'team.participant_added', 'participant', data.id, { team_id: teamId })
    if (body.send_waiver !== false && data.guardian_email) {
      try {
        await sendParticipantWaiverRequest(supabase, data, team.name)
        await recordAdminAction(supabase, admin.id, 'team.waiver_requested', 'participant', data.id, { team_id: teamId })
        return { success: true, participant: data, notice: `${data.full_name} added. Waiver emailed to ${data.guardian_email}.` }
      } catch (err: any) {
        console.error('[admin/teams] Waiver email failed after adding participant:', err?.message || err)
        return { success: true, participant: data, warning: `${data.full_name} added, but the waiver email did not send. Use Email waiver on the roster to try again.` }
      }
    }
    return { success: true, participant: data, ...(data.guardian_email ? {} : { notice: `${data.full_name} added. Add a guardian email to send the waiver.` }) }
  }

  if (action === 'request-waiver') {
    const { data: participant } = await (supabase as any).from('team_participants')
      .select('id,full_name,guardian_email').eq('id', String(body.participant_id || '')).eq('team_id', teamId).eq('status', 'active').maybeSingle()
    if (!participant) throw createError({ statusCode: 404, statusMessage: 'Participant not found.' })
    await sendParticipantWaiverRequest(supabase, participant, team.name)
    await recordAdminAction(supabase, admin.id, 'team.waiver_requested', 'participant', participant.id, { team_id: teamId })
    return { success: true, notice: `Waiver emailed to ${participant.guardian_email} for ${participant.full_name}.` }
  }

  if (action === 'request-missing-waivers') {
    // Email every active player on the team who has no current signed waiver
    const { data: participants, error } = await (supabase as any).from('team_participants')
      .select('id,full_name,guardian_email,waiver_signature_id,waiver_signatures!team_participants_waiver_signature_id_fkey(expires_at,revoked_at)')
      .eq('team_id', teamId).eq('status', 'active')
    if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to load the roster.' })
    const missing = (participants || []).filter((p: any) => !participantWaiverCurrent(p))
    if (!missing.length) return { success: true, notice: 'Every player on this team has a current waiver.' }
    const sendable = missing.filter((p: any) => p.guardian_email)
    const noEmail = missing.filter((p: any) => !p.guardian_email).map((p: any) => p.full_name)
    const results = []
    for (const participant of sendable) {
      // One at a time so the mail server isn't flooded
      try { await sendParticipantWaiverRequest(supabase, participant, team.name); results.push({ participant, ok: true }) }
      catch (err: any) { console.error('[admin/teams] Waiver email failed:', participant.id, err?.message || err); results.push({ participant, ok: false }) }
    }
    const sent = results.filter(r => r.ok)
    const failed = results.filter(r => !r.ok).map(r => r.participant.full_name)
    await recordAdminAction(supabase, admin.id, 'team.waivers_requested', 'team', teamId, { sent: sent.length, failed: failed.length, no_email: noEmail.length })
    const parts = [`Waiver emailed for ${sent.length} of ${missing.length} unsigned player${missing.length === 1 ? '' : 's'}.`]
    if (noEmail.length) parts.push(`No guardian email: ${noEmail.join(', ')}.`)
    if (failed.length) parts.push(`Did not send: ${failed.join(', ')}.`)
    return { success: true, [failed.length || noEmail.length ? 'warning' : 'notice']: parts.join(' ') }
  }

  if (action === 'add-member') {
    const email = String(body.email || '').trim().toLowerCase()
    const role = body.role === 'manager' ? 'manager' : 'coach'
    const { data: profile } = await (supabase as any).from('profiles').select('id,email,full_name').ilike('email', email).maybeSingle()
    if (!profile) throw createError({ statusCode: 404, statusMessage: 'Create the account first, then add it to the team.' })
    const { data, error } = await (supabase as any).from('team_members').upsert({
      team_id: teamId, user_id: profile.id, email: profile.email, full_name: profile.full_name, role, status: 'active',
    }, { onConflict: 'team_id,email' }).select('*').single()
    if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to add the team member.' })
    await recordAdminAction(supabase, admin.id, 'team.member_added', 'team_member', data.id, { team_id: teamId, user_id: profile.id, role })
    return { success: true, member: data }
  }

  if (action === 'adjust-hours') {
    const packageType = body.package_type === 'buyout' ? 'buyout' : 'standard'
    const delta = Number(body.hours_delta)
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 500) throw createError({ statusCode: 400, statusMessage: 'Enter a non-zero hour adjustment.' })
    let { data: pkg } = await (supabase as any).from('team_packages').select('*').eq('team_id', teamId).eq('package_type', packageType).eq('status', 'active').order('created_at').limit(1).maybeSingle()
    if (!pkg) {
      const result = await (supabase as any).from('team_packages').insert({
        team_id: teamId, purchased_by: team.created_by, package_type: packageType,
        package_name: `Admin ${packageType} balance`, hours_purchased: Math.max(delta, 0), hours_remaining: Math.max(delta, 0),
        amount_cents: 0, status: 'active', purchased_at: new Date().toISOString(),
      }).select('*').single()
      pkg = result.data
      if (result.error || !pkg) throw createError({ statusCode: 500, statusMessage: 'Unable to create the team balance.' })
      if (delta < 0) throw createError({ statusCode: 400, statusMessage: 'This team has no hours to subtract.' })
    } else {
      const next = Number(pkg.hours_remaining) + delta
      if (next < 0) throw createError({ statusCode: 400, statusMessage: 'The adjustment cannot make the balance negative.' })
      const { error } = await (supabase as any).from('team_packages').update({ hours_remaining: next, hours_purchased: Math.max(Number(pkg.hours_purchased), next) }).eq('id', pkg.id)
      if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to adjust the team balance.' })
    }
    await (supabase as any).from('team_package_ledger').insert({
      team_package_id: pkg.id, hours_delta: delta, reason: String(body.reason || 'Admin adjustment'), created_by: admin.id,
    })
    await recordAdminAction(supabase, admin.id, 'team.hours_adjusted', 'team', teamId, { package_type: packageType, hours_delta: delta })
    return { success: true }
  }

  if (action === 'set-membership-code') {
    const code = normalizeCode(body.membership_code)
    if (code && !/^[A-Z0-9_-]{3,30}$/.test(code)) throw createError({ statusCode: 400, statusMessage: 'Codes are 3–30 letters, numbers, dashes, or underscores.' })
    const endsOn = String(body.membership_discount_ends_on || '').trim() || null
    if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) throw createError({ statusCode: 400, statusMessage: 'Enter the contract end date as a date.' })
    const plan = ['individual', 'family'].includes(body.membership_code_plan) ? body.membership_code_plan : 'any'
    const { error } = await (supabase as any).from('teams').update({
      membership_code: code || null, membership_code_plan: plan,
      membership_includes_turf: body.membership_includes_turf !== false, membership_discount_ends_on: endsOn,
      updated_at: new Date().toISOString(),
    }).eq('id', teamId)
    if (error?.code === '23505') throw createError({ statusCode: 409, statusMessage: 'Another team already uses that code.' })
    if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to save the membership code.' })
    await recordAdminAction(supabase, admin.id, 'team.membership_code_set', 'team', teamId, { code: code || null, plan, includes_turf: body.membership_includes_turf !== false, ends_on: endsOn })

    // The discount comes from a Stripe promotion code with the same name; say so if it's missing.
    let warning: string | null = null
    if (code) {
      try {
        const { stripe } = stripeClient()
        const { data } = await stripe.promotionCodes.list({ code, active: true, limit: 1 })
        if (!data.length) warning = `Saved, but Stripe has no active promotion code "${code}" yet. Create it on the team's coupon so members get the discount.`
      } catch {
        warning = 'Saved, but Stripe could not be checked for the promotion code.'
      }
    }
    return { success: true, warning }
  }

  throw createError({ statusCode: 400, statusMessage: 'Unknown team action.' })
})
