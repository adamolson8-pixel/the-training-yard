import { createHash } from 'node:crypto'
import { participantTitle, participantParagraphs, participantAcceptance, participantPhotoConsent } from '../../lib/participantWaiver.mjs'
import type { H3Event } from 'h3'
import { emailSignedWaiverCopy } from './waiverPdf'

/** Shared evidence, roster update and receipt for private invitations and verified self-registration. */
export async function recordParticipantWaiver(supabase: any, event: H3Event, participant: any, signerName: string, relationship: string, photoConsent: boolean) {
  const { data: document } = await supabase.from('waiver_documents').select('*')
    .eq('slug', 'facility-liability-release').eq('active', true).order('version', { ascending: false }).limit(1).single()
  if (!document) throw createError({ statusCode: 503, statusMessage: 'The waiver document is unavailable.' })
  const content = [participantTitle, ...participantParagraphs, participantAcceptance, participantPhotoConsent].join('\n\n')
  const { data: signature, error } = await supabase.from('waiver_signatures').insert({
    document_id: document.id, team_id: participant.team_id, participant_id: participant.id,
    participant_name: participant.full_name, participant_date_of_birth: participant.date_of_birth,
    signer_name: signerName, guardian_relationship: relationship, liability_accepted: true,
    photo_consent: photoConsent, ip_address: getRequestIP(event, { xForwardedFor: true }) || null,
    user_agent: getHeader(event, 'user-agent') || null,
    document_snapshot: {
      slug: document.slug, version: document.version, variant: 'participant', title: participantTitle,
      content, content_hash: createHash('sha256').update(content).digest('hex'),
      agreement: participantAcceptance, optional_photo_consent: participantPhotoConsent,
    },
    expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
  }).select('id,signed_at').single()
  if (error || !signature) throw createError({ statusCode: 500, statusMessage: 'Unable to record the waiver.' })
  // Only attach if the verified player and their previous waiver are still unchanged.
  let update = supabase.from('team_participants').update({
    date_of_birth: participant.date_of_birth,
    waiver_signature_id: signature.id, guardian_name: signerName, guardian_relationship: relationship,
    waiver_token_hash: null, waiver_token_expires_at: null,
  }).eq('id', participant.id).eq('team_id', participant.team_id).eq('status', 'active')
    .eq('full_name', participant.full_name).eq('guardian_email', participant.guardian_email)
  update = participant.waiver_signature_id
    ? update.eq('waiver_signature_id', participant.waiver_signature_id)
    : update.is('waiver_signature_id', null)
  if (participant.waiver_token_hash) update = update.eq('waiver_token_hash', participant.waiver_token_hash)
  if (participant.updated_at) update = update.eq('updated_at', participant.updated_at)
  const { data: linked, error: linkError } = await update.select('id').maybeSingle()
  if (linkError || !linked) {
    // A lost response can mask a successful update. Recheck before revoking this attempt.
    const check = await supabase.from('team_participants').select('waiver_signature_id').eq('id', participant.id).maybeSingle()
    if (check.error || check.data?.waiver_signature_id !== signature.id) {
      if (!check.error) await supabase.from('waiver_signatures').update({ revoked_at: new Date().toISOString() }).eq('id', signature.id)
      throw createError({ statusCode: 409, statusMessage: 'We could not confirm the roster update. Please try again or contact your coach.' })
    }
  }

  // Only send the PDF to the address verified by the link or email code.
  const copyEmailed = await emailSignedWaiverCopy(participant.guardian_email, {
    variant: 'participant',
    signatureId: signature.id,
    signedAt: signature.signed_at || new Date().toISOString(),
    signerName,
    relationship,
    participantName: participant.full_name,
    participantDob: participant.date_of_birth,
    teamName: participant.teams?.name || null,
    photoConsent,
    agreementStatement: participantAcceptance,
    ipAddress: getRequestIP(event, { xForwardedFor: true }) || null,
    userAgent: getHeader(event, 'user-agent') || null,
    documentVersion: document.version,
  })
  return { success: true, copyEmailed }
}
