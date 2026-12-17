import { VIEW_AS_COOKIE } from '../utils/auth'
import { findRosterTeam } from '../utils/rosterLinks'
import { serverSupabaseServiceRole } from '#supabase/server'
import { facilityDateParts } from '../utils/booking'
import { sendEmail, emailWrapper } from '../utils/email'
import { escapeHtml } from '../utils/sanitize'
import { participantWaiverCurrent } from '../utils/teamWaiverRequest'
import { recordParticipantWaiver } from '../utils/participantWaiver'
import {
  registrationTeam, registrationDetails, registrationChallenge, checkRegistrationCode,
  registrationPlayerId, matchingParticipant, rosterName, limitRegistrationAttempts,
} from '../utils/teamRegistration'

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store')
  const method = getMethod(event)
  if (method !== 'GET' && method !== 'POST') throw createError({ statusCode: 405, message: 'Method not allowed.' })
  const preview = method === 'GET'
  const body = preview ? getQuery(event) : await readBody(event)
  const supabase = serverSupabaseServiceRole(event) as any
  const teamId = body?.slug !== undefined
    ? await findRosterTeam(supabase, body.slug)
    : registrationTeam(preview ? getHeader(event, 'x-team-invite') : body?.token)
  const { data: team, error } = await supabase.from('teams').select('id,name').eq('id', teamId).maybeSingle()
  if (error) throw createError({ statusCode: 503, message: 'Could not load this team. Please try again.' })
  if (!team) throw createError({ statusCode: 404, message: 'This roster link is no longer available.' })
  const today = facilityDateParts(new Date()).date
  if (preview || body.action === 'details') {
    return { teamName: team.name, today, ...(getCookie(event, VIEW_AS_COOKIE) ? { readOnly: true } : {}) }
  }

  const details = registrationDetails(body, today)
  const { playerName, email, dateOfBirth, relationship } = details
  const ip = getHeader(event, 'x-nf-client-connection-ip') || getRequestIP(event) || 'unknown'
  if (body.action === 'code') {
    limitRegistrationAttempts('code', ip, email)
    const { challenge, code } = registrationChallenge(teamId, details)
    try {
      await sendEmail({
        to: email,
        subject: 'Your Training Yard roster verification code',
        html: emailWrapper('Verify your email', `<p>Use this code to join the <strong>${escapeHtml(team.name)}</strong> roster at The Training Yard.</p>
          <p style="font-size:30px;font-weight:bold;letter-spacing:4px">${code}</p>
          <p>It expires in 10 minutes. If you didn’t request a code, you can ignore this email.</p>`),
        text: `Your Training Yard team roster verification code is ${code}. It expires in 10 minutes. If you didn’t request it, ignore this email.`,
      })
    } catch {
      throw createError({ statusCode: 502, message: 'We couldn’t send a code. Check the address and try again.' })
    }
    return { challenge }
  }
  if (body.action !== 'join') throw createError({ statusCode: 400, message: 'Invalid registration request.' })
  limitRegistrationAttempts('join', ip, email)
  checkRegistrationCode(teamId, details, body.challenge, body.code)
  const signerName = rosterName(body.signerName)
  if (body.liabilityAccepted !== true || signerName.length < 2 || signerName.length > 120) {
    throw createError({ statusCode: 400, message: 'Enter your full name and accept the liability waiver.' })
  }
  if (relationship === 'self' && signerName.toLowerCase() !== playerName.toLowerCase()) {
    throw createError({ statusCode: 400, message: 'Your signature must match your player name.' })
  }

  // A registration never grants portal access, assigns staff roles or updates a membership.
  const { data: roster, error: rosterError, count } = await supabase.from('team_participants')
    .select('id,team_id,full_name,date_of_birth,guardian_email,status,updated_at,waiver_signature_id,waiver_signatures!team_participants_waiver_signature_id_fkey(expires_at,revoked_at)', { count: 'exact' })
    .eq('team_id', teamId)
  if (rosterError || !roster || count > roster.length) {
    throw createError({ statusCode: 503, message: 'We couldn’t check this roster. Contact your coach for help.' })
  }
  let participant = matchingParticipant(roster, details)
  if (participantWaiverCurrent(participant)) return { success: true, alreadyCurrent: true, copyEmailed: false }
  if (!participant) {
    const { data: added, error: insertError } = await supabase.from('team_participants').insert({
      id: registrationPlayerId(teamId, playerName), team_id: teamId, full_name: playerName, date_of_birth: dateOfBirth,
      guardian_email: email, guardian_name: signerName, guardian_relationship: relationship,
    }).select('id,team_id,full_name,guardian_email,updated_at').single()
    if (insertError || !added) throw createError({ statusCode: 409, message: 'We couldn’t add the player. Please try again or contact your coach.' })
    participant = added
  }
  const result = await recordParticipantWaiver(supabase, event, {
    ...participant, date_of_birth: dateOfBirth, teams: { name: team.name },
  }, signerName, relationship, body.photoConsent === true)
  return { ...result, alreadyCurrent: false }
})
