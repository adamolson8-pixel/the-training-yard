import { participantWaiverCurrent, sendParticipantWaiverRequest } from './teamWaiverRequest'

export const ROSTER_UPLOAD_MAX = 200

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Adds uploaded roster rows to a team. Rows are validated again here (never trust the browser);
 * a player already on the active roster under the same name is skipped, not duplicated.
 */
export async function bulkAddParticipants(supabase: any, teamId: string, input: unknown) {
  if (!Array.isArray(input) || !input.length) throw createError({ statusCode: 400, statusMessage: 'The file has no players to add.' })
  if (input.length > ROSTER_UPLOAD_MAX) throw createError({ statusCode: 400, statusMessage: `Upload ${ROSTER_UPLOAD_MAX} players or fewer at a time.` })
  const { data: existing } = await supabase.from('team_participants').select('full_name').eq('team_id', teamId).eq('status', 'active')
  const seen = new Set((existing || []).map((p: any) => String(p.full_name).trim().toLowerCase()))
  const rows: any[] = [], skipped: string[] = []
  for (const raw of input as any[]) {
    const fullName = String(raw?.full_name || '').trim().slice(0, 120)
    if (fullName.length < 2) continue
    const key = fullName.toLowerCase()
    if (seen.has(key)) { skipped.push(fullName); continue }
    seen.add(key)
    const email = String(raw?.guardian_email || '').trim().toLowerCase()
    const dob = String(raw?.date_of_birth || '').trim()
    rows.push({
      team_id: teamId,
      full_name: fullName,
      guardian_email: EMAIL_RE.test(email) ? email.slice(0, 254) : null,
      guardian_name: String(raw?.guardian_name || '').trim().slice(0, 120) || null,
      guardian_relationship: String(raw?.guardian_relationship || '').trim().slice(0, 60) || null,
      date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(dob) && !Number.isNaN(Date.parse(dob)) ? dob : null,
    })
  }
  if (!rows.length) return { added: [] as any[], skipped }
  const { data, error } = await supabase.from('team_participants').insert(rows).select('id,full_name,guardian_email')
  if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to add the players.' })
  return { added: data || [], skipped }
}

/** Emails a waiver link for each given participant, one at a time so the mail server isn't flooded. */
export async function sendWaiverRequests(supabase: any, participants: any[], teamName?: string | null) {
  const sent: string[] = [], failed: string[] = [], noEmail: string[] = []
  for (const participant of participants) {
    if (!participant.guardian_email) { noEmail.push(participant.full_name); continue }
    try { await sendParticipantWaiverRequest(supabase, participant, teamName); sent.push(participant.full_name) }
    catch (err: any) { console.error('[teamRoster] Waiver email failed:', participant.id, err?.message || err); failed.push(participant.full_name) }
  }
  return { sent, failed, noEmail }
}

/** Emails the waiver to every active player on the team without a current signed waiver. */
export async function sendMissingTeamWaivers(supabase: any, teamId: string, teamName?: string | null) {
  const { data, error } = await supabase.from('team_participants')
    .select('id,full_name,guardian_email,waiver_signature_id,waiver_signatures!team_participants_waiver_signature_id_fkey(expires_at,revoked_at)')
    .eq('team_id', teamId).eq('status', 'active')
  if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to load the roster.' })
  const missing = (data || []).filter((p: any) => !participantWaiverCurrent(p))
  return { missing: missing.length, ...(await sendWaiverRequests(supabase, missing, teamName)) }
}

/** One plain sentence or two describing a send, for the page's notice. */
export function describeWaiverSend(result: { sent: string[]; failed: string[]; noEmail: string[] }, total?: number) {
  const parts: string[] = []
  const count = total ?? result.sent.length + result.failed.length + result.noEmail.length
  parts.push(`Waiver emailed for ${result.sent.length} of ${count} player${count === 1 ? '' : 's'}.`)
  if (result.noEmail.length) parts.push(`No guardian email: ${result.noEmail.join(', ')}.`)
  if (result.failed.length) parts.push(`Did not send: ${result.failed.join(', ')}.`)
  return { message: parts.join(' '), clean: !result.failed.length && !result.noEmail.length }
}
