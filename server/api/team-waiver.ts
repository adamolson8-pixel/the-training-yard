import { createHash } from 'node:crypto'
import { serverSupabaseServiceRole } from '#supabase/server'
import { recordParticipantWaiver } from '../utils/participantWaiver'

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export default defineEventHandler(async (event) => {
  const method = getMethod(event)
  const body = method === 'POST' ? await readBody(event) : getQuery(event)
  const token = String(body.token || '')
  if (token.length < 32) throw createError({ statusCode: 400, statusMessage: 'Invalid waiver link.' })
  const supabase = serverSupabaseServiceRole(event)
  const { data: participant } = await (supabase as any).from('team_participants')
    .select('id,team_id,full_name,date_of_birth,guardian_name,guardian_email,waiver_signature_id,waiver_token_expires_at,waiver_token_hash,status,updated_at,teams(name)')
    .eq('waiver_token_hash', hashToken(token)).maybeSingle()
  if (!participant || participant.status !== 'active' || participant.waiver_signature_id || !participant.waiver_token_expires_at || new Date(participant.waiver_token_expires_at) <= new Date()) {
    throw createError({ statusCode: 400, statusMessage: 'This waiver link is invalid, expired, or already completed.' })
  }
  if (method === 'GET') {
    setHeader(event, 'Cache-Control', 'no-store')
    return { participantName: participant.full_name, teamName: participant.teams?.name || '', guardianName: participant.guardian_name || '' }
  }
  const signerName = String(body.signerName || '').trim()
  const relationship = String(body.guardianRelationship || '').trim()
  if (body.liabilityAccepted !== true || signerName.length < 2 || relationship.length < 2) {
    throw createError({ statusCode: 400, statusMessage: 'Signer name, relationship, and liability acceptance are required.' })
  }
  return recordParticipantWaiver(supabase, event, participant, signerName, relationship, body.photoConsent === true)
})
