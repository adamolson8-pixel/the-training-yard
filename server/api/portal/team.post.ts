import { createHash, randomBytes } from 'node:crypto'
import { serverSupabaseServiceRole } from '#supabase/server'
import { requireAuth } from '../../utils/auth'
import { sendEmail } from '../../utils/email'
import { escapeHtml } from '../../utils/sanitize'
import { teamCodeActive } from '../../utils/teamMembership'
import { sendParticipantWaiverRequest } from '../../utils/teamWaiverRequest'
import { bulkAddParticipants, describeWaiverSend, sendMissingTeamWaivers, sendWaiverRequests } from '../../utils/teamRoster'

const SIGNUP_LINK_MAX_EMAILS = 30

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const body = await readBody(event)
  const action = String(body.action || '')
  const supabase = serverSupabaseServiceRole(event)

  if (action === 'accept-invitation') {
    const token = String(body.token || '')
    if (token.length < 32) throw createError({ statusCode: 400, statusMessage: 'Invalid invitation.' })
    const { data: invitation } = await (supabase as any).from('team_invitations').select('id,team_id,email,role,expires_at,accepted_at')
      .eq('token_hash', hashToken(token)).maybeSingle()
    if (!invitation || invitation.accepted_at || new Date(invitation.expires_at) <= new Date() || invitation.email.toLowerCase() !== user.email?.toLowerCase()) {
      throw createError({ statusCode: 400, statusMessage: 'This invitation is invalid, expired, or belongs to another email.' })
    }
    await (supabase as any).from('team_members').upsert({
      team_id: invitation.team_id, user_id: user.id, email: user.email, full_name: (user as any).user_metadata?.full_name || null,
      role: invitation.role, status: 'active',
    }, { onConflict: 'team_id,email' })
    await (supabase as any).from('team_invitations').update({ accepted_at: new Date().toISOString() }).eq('id', invitation.id)
    return { success: true }
  }

  const teamId = String(body.teamId || '')
  const { data: access } = await (supabase as any).from('team_members').select('role').eq('team_id', teamId).eq('user_id', user.id).eq('status', 'active').maybeSingle()
  if (!access || !['owner', 'coach', 'manager'].includes(access.role)) throw createError({ statusCode: 403, statusMessage: 'Team manager access is required.' })

  if (action === 'add-participant') {
    const fullName = String(body.fullName || '').trim()
    if (fullName.length < 2) throw createError({ statusCode: 400, statusMessage: 'Participant name is required.' })
    const { data, error } = await (supabase as any).from('team_participants').insert({
      team_id: teamId, full_name: fullName, date_of_birth: body.dateOfBirth || null,
      guardian_name: String(body.guardianName || '').trim() || null,
      guardian_email: String(body.guardianEmail || '').trim().toLowerCase() || null,
      guardian_relationship: String(body.guardianRelationship || '').trim() || null,
    }).select('id').single()
    if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to add the participant.' })
    return { success: true, participantId: data.id }
  }

  if (action === 'invite-coach') {
    const email = String(body.email || '').trim().toLowerCase()
    const role = body.role === 'manager' ? 'manager' : 'coach'
    if (!/^\S+@\S+\.\S+$/.test(email)) throw createError({ statusCode: 400, statusMessage: 'Enter a valid coach email.' })
    const { data: team } = await (supabase as any).from('teams').select('name').eq('id', teamId).single()
    const { data: profile } = await (supabase as any).from('profiles').select('id,full_name').ilike('email', email).maybeSingle()
    let inviteUrl = ''
    if (profile) {
      await (supabase as any).from('team_members').upsert({ team_id: teamId, user_id: profile.id, email, full_name: profile.full_name, role, status: 'active' }, { onConflict: 'team_id,email' })
    } else {
      const token = randomBytes(32).toString('hex')
      await (supabase as any).from('team_invitations').insert({
        team_id: teamId, email, role, token_hash: hashToken(token), invited_by: user.id,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      })
      const siteUrl = String(useRuntimeConfig().public.siteUrl || process.env.URL || 'https://trainingyarddsm.com').replace(/\/$/, '')
      inviteUrl = `${siteUrl}/login?signup=true&redirect=${encodeURIComponent(`/portal/team?invite=${token}`)}`
    }
    await sendEmail({
      to: email,
      subject: `You're invited to ${team?.name || 'a Training Yard team'}`,
      html: `<p>${escapeHtml(user.email || 'A coach')} invited you to help manage <strong>${escapeHtml(team?.name || 'their team')}</strong> at The Training Yard.</p><p>${inviteUrl ? `<a href="${inviteUrl}">Create your account and accept the invitation</a>` : '<a href="https://trainingyarddsm.com/portal/team">Open your team portal</a>'}</p>`,
    })
    return { success: true, existingAccount: Boolean(profile) }
  }

  if (action === 'send-signup-link') {
    // Coach emails the player membership signup link (team code) to one or more players/parents
    const emails = [...new Set(String(body.emails ?? body.email ?? '').split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))]
    if (!emails.length) throw createError({ statusCode: 400, statusMessage: 'Enter at least one email.' })
    if (emails.length > SIGNUP_LINK_MAX_EMAILS) throw createError({ statusCode: 400, statusMessage: `Send to ${SIGNUP_LINK_MAX_EMAILS} emails or fewer at a time.` })
    const invalid = emails.filter(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    if (invalid.length) throw createError({ statusCode: 400, statusMessage: `Check these emails: ${invalid.join(', ')}` })
    const { data: team } = await (supabase as any).from('teams')
      .select('id,name,membership_code,membership_code_plan,membership_includes_turf,membership_discount_ends_on').eq('id', teamId).single()
    if (!team?.membership_code) throw createError({ statusCode: 400, statusMessage: 'This team has no player signup code yet. Contact us to set one up.' })
    if (!teamCodeActive(team)) throw createError({ statusCode: 400, statusMessage: 'This team rate has ended. Contact us to renew it for your players.' })
    const { data: sender } = await (supabase as any).from('profiles').select('full_name').eq('id', user.id).maybeSingle()
    const siteUrl = String(useRuntimeConfig().public.siteUrl || process.env.URL || 'https://trainingyarddsm.com').replace(/\/$/, '')
    const link = `${siteUrl}/portal/membership?team=${encodeURIComponent(team.membership_code)}`
    const coach = escapeHtml(sender?.full_name || 'Your coach')
    const teamName = escapeHtml(team.name)
    const html = `<p>${coach} invited you to sign up for a Training Yard player membership at the <strong>${teamName}</strong> team rate.</p>`
      + `<p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#f59e0b;color:#000;font-weight:bold;text-decoration:none;border-radius:8px">Sign up at the team rate</a></p>`
      + `<p>Team code: <strong>${escapeHtml(team.membership_code)}</strong>. If the button doesn't work, copy this link into your browser:<br>${link}</p>`
      + `<p>Create your account (or log in), fill in the player's details and waiver, and you'll be added to the ${teamName} roster automatically.</p>`
      + `<p>The Training Yard<br>2519 NW 66th Ave, Des Moines</p>`
    const results = await Promise.allSettled(emails.map(to => sendEmail({ to, subject: `${team.name} player membership at The Training Yard`, html })))
    const failed = emails.filter((_, i) => results[i]?.status === 'rejected')
    if (failed.length === emails.length) throw createError({ statusCode: 502, statusMessage: 'Unable to send the email right now. Please try again.' })
    return { success: true, sent: emails.length - failed.length, failed }
  }

  if (action === 'request-waiver') {
    const participantId = String(body.participantId || '')
    const { data: participant } = await (supabase as any).from('team_participants')
      .select('id,full_name,guardian_email,teams(name)').eq('id', participantId).eq('team_id', teamId).maybeSingle()
    if (!participant) throw createError({ statusCode: 404, statusMessage: 'Participant not found.' })
    await sendParticipantWaiverRequest(supabase, participant, participant.teams?.name)
    return { success: true }
  }

  if (action === 'bulk-add-participants') {
    const { data: team } = await (supabase as any).from('teams').select('name').eq('id', teamId).maybeSingle()
    const { added, skipped } = await bulkAddParticipants(supabase, teamId, body.rows)
    const parts = [`${added.length} player${added.length === 1 ? '' : 's'} added.`]
    if (skipped.length) parts.push(`Already on the roster, skipped: ${skipped.join(', ')}.`)
    let clean = !skipped.length
    if (body.sendWaivers && added.length) {
      const described = describeWaiverSend(await sendWaiverRequests(supabase, added, team?.name))
      parts.push(described.message); clean = clean && described.clean
    }
    return { success: true, message: parts.join(' '), clean }
  }

  if (action === 'request-missing-waivers') {
    const { data: team } = await (supabase as any).from('teams').select('name').eq('id', teamId).maybeSingle()
    const result = await sendMissingTeamWaivers(supabase, teamId, team?.name)
    if (!result.missing) return { success: true, message: 'Every player on this team has a current waiver.', clean: true }
    const described = describeWaiverSend(result, result.missing)
    return { success: true, message: described.message, clean: described.clean }
  }

  throw createError({ statusCode: 400, statusMessage: 'Unknown team action.' })
})
