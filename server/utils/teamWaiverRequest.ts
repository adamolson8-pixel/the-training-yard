import { createHash, randomBytes } from 'node:crypto'
import { sendEmail } from './email'
import { escapeHtml } from './sanitize'

/** Waiver links for team participants last 14 days. */
const WAIVER_LINK_DAYS = 14

interface WaiverRequestParticipant {
  id: string
  full_name: string
  guardian_email: string | null
}

/**
 * Issues a fresh private waiver link for one team participant and emails it to the guardian.
 * Shared by the coach portal (My Team) and admin Teams so both send the same email.
 * Throws when the participant has no guardian email or the email can't be sent.
 */
export async function sendParticipantWaiverRequest(supabase: any, participant: WaiverRequestParticipant, teamName?: string | null) {
  if (!participant.guardian_email) throw createError({ statusCode: 400, statusMessage: 'Add a guardian email before requesting the waiver.' })
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + WAIVER_LINK_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const { error } = await supabase.from('team_participants').update({
    waiver_token_hash: createHash('sha256').update(token).digest('hex'),
    waiver_token_expires_at: expiresAt,
    waiver_requested_at: new Date().toISOString(),
  }).eq('id', participant.id)
  if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to create the waiver link.' })
  const siteUrl = String(useRuntimeConfig().public.siteUrl || process.env.URL || 'https://trainingyarddsm.com').replace(/\/$/, '')
  const waiverUrl = `${siteUrl}/team-waiver?token=${token}`
  await sendEmail({
    to: participant.guardian_email,
    subject: `Waiver required for ${participant.full_name}`,
    html: `<p>Please review and sign The Training Yard liability waiver for <strong>${escapeHtml(participant.full_name)}</strong>${teamName ? `, a participant with <strong>${escapeHtml(teamName)}</strong>` : ''}.</p><p><a href="${waiverUrl}">Review and sign the participant waiver</a></p><p>This private link expires in ${WAIVER_LINK_DAYS} days.</p>`,
  })
}

/** True when the participant has a current, unrevoked signed waiver. */
export function participantWaiverCurrent(participant: any) {
  const signature = participant?.waiver_signatures
  return Boolean(participant?.waiver_signature_id && signature && !signature.revoked_at && (!signature.expires_at || new Date(signature.expires_at) > new Date()))
}
