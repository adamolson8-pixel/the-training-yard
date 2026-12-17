import { createHash } from 'node:crypto'
import { MAX_FILE_SIZE, MAX_TRANSCRIPT, teamFileType } from '../../lib/teamDocumentFiles.mjs'
import { suggestTeamDocument } from '../../lib/teamDocumentSuggestions.mjs'

const formats = new Map([['application/pdf', 'pdf'], ['image/jpeg', 'jpg'], ['image/png', 'png']])
export const INTAKE_BUCKET = 'compliance-documents'
export const isTeamUpload = (doc: any) => !!doc?.team_id && doc.storage_path?.startsWith('intake/' + doc.team_id + '/')

export function teamUploadInfo(teamId: string, body: any) {
  const { hash, mime, size, filename, text } = body || {}
  if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash) || !formats.has(mime) ||
      !Number.isInteger(size) || size < 1 || size > MAX_FILE_SIZE || typeof filename !== 'string' ||
      !filename.trim() || filename.length > 255 || /[\0-\x1f/\\]/.test(filename) ||
      typeof text !== 'string' || text.length > MAX_TRANSCRIPT || text.includes('\0')) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid file. Use a PDF, JPG or PNG up to 10 MB.' })
  }
  // A team-specific, content-derived UUID makes parallel uploads and retries idempotent.
  const digest = createHash('sha256').update(teamId + ':' + hash).digest('hex')
  const id = [digest.slice(0, 8), digest.slice(8, 12), '8' + digest.slice(13, 16), 'a' + digest.slice(17, 20), digest.slice(20, 32)].join('-')
  return { id, path: 'intake/' + teamId + '/' + hash + '.' + formats.get(mime), hash, mime, size, filename, text }
}

export function matchesTeamUpload(meta: ReturnType<typeof teamUploadInfo>, bytes: Uint8Array) {
  return bytes.length === meta.size && teamFileType(bytes) === meta.mime &&
    createHash('sha256').update(bytes).digest('hex') === meta.hash
}

export function pendingTeamDocument(team: any, meta: ReturnType<typeof teamUploadInfo>, participants: any[], adminId: string) {
  const suggestion = suggestTeamDocument({ text: meta.text, filename: meta.filename, teamName: team.name,
    participants: participants.filter(person => person.team_id === team.id && person.status === 'active') })
  const participantId = suggestion.participantId || null
  return {
    id: meta.id, team_id: team.id, entity_type: participantId ? 'participant' : 'team', participant_id: participantId,
    document_type: suggestion.documentType, title: suggestion.title, status: 'pending',
    storage_path: meta.path, original_filename: meta.filename, mime_type: meta.mime, uploaded_by: adminId,
    // The transcript stays on the private record. No inferred signature or expiration is evidence.
    notes: meta.text, signed_at: null, expires_at: null, signer_name: null,
  }
}

export async function getTeamUpload(db: any, id: string | undefined, teamId?: string) {
  if (!teamId || !id || !/^[a-f0-9-]{36}$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Choose a team and document.' })
  const { data, error } = await db.from('compliance_documents').select('*').eq('id', id).eq('team_id', teamId).maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: 'Could not load this document.' })
  if (!isTeamUpload(data)) throw createError({ statusCode: 404, statusMessage: 'Team upload not found.' })
  return data
}

export function checkUploadReview(fields: Record<string, string>) {
  const signed = fields.document_type !== 'other'
  const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
  if (!fields.title?.trim() || fields.title.length > 255 || fields.notes?.length > MAX_TRANSCRIPT ||
      fields.confirmed !== 'true' || fields.status !== (signed ? 'signed' : 'active') ||
      (fields.document_type === 'contract' && fields.entity_type !== 'team') ||
      (signed && (!isDate(fields.signed_at) || (fields.signer_name?.trim().length || 0) < 2)) ||
      (fields.expires_at && (!isDate(fields.expires_at) || (signed && fields.expires_at < fields.signed_at)))) {
    throw createError({ statusCode: 400, statusMessage: 'Review the original, filing details, signer and dates before confirming.' })
  }
}
