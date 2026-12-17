import { serverSupabaseServiceRole } from '#supabase/server'
import { requireAdmin } from '../../../utils/auth'
import { recordAdminAction } from '../../../utils/adminAudit'
import { documentTeam } from '../../../utils/documentTeam'
import { INTAKE_BUCKET, matchesTeamUpload, pendingTeamDocument, teamUploadInfo } from '../../../utils/teamDocumentIntake'
import { suggestTeamDocument } from '../../../../lib/teamDocumentSuggestions.mjs'

export default defineEventHandler(async event => {
  const admin = await requireAdmin(event)
  setHeader(event, 'Cache-Control', 'no-store')
  const db = serverSupabaseServiceRole(event) as any
  const team = await documentTeam(event, db)
  if (!team) throw createError({ statusCode: 400, statusMessage: 'Choose a team.' })
  const body = await readBody(event)
  const meta = teamUploadInfo(team.id, body)
  const { data: existing, error } = await db.from('compliance_documents').select('id')
    .eq('team_id', team.id).eq('id', meta.id).maybeSingle()
  if (error) throw createError({ statusCode: 503, statusMessage: 'Could not check team files. Try again.' })
  if (existing) return { duplicate: true }
  const suggestion = suggestTeamDocument({ text: meta.text, filename: meta.filename, teamName: team.name })
  if (suggestion.teamMismatch && body.confirmTeam !== true) return { teamMismatch: true }

  const bucket = db.storage.from(INTAKE_BUCKET)
  if (body.action === 'prepare') {
    // Send files directly to private storage so the full 10 MB bucket limit works on Netlify.
    const { data, error } = await bucket.createSignedUploadUrl(meta.path, { upsert: false })
    if (error || !data) throw createError({ statusCode: 503, statusMessage: 'Unable to start private upload.' })
    return { path: meta.path, token: data.token }
  }
  if (body.action !== 'file') throw createError({ statusCode: 400, statusMessage: 'Invalid upload action.' })

  const { data: original, error: fileError } = await bucket.download(meta.path)
  if (fileError || !original) throw createError({ statusCode: 409, statusMessage: 'Upload incomplete. Retry this file.' })
  if (original.type.split(';')[0] !== meta.mime || !matchesTeamUpload(meta, new Uint8Array(await original.arrayBuffer()))) {
    throw createError({ statusCode: 400, statusMessage: 'The uploaded file does not match the selected document.' })
  }

  const { data: people, error: rosterError } = await db.from('team_participants').select('id,full_name,team_id,status')
    .eq('team_id', team.id).eq('status', 'active')
  if (rosterError) throw createError({ statusCode: 503, statusMessage: 'Could not check the roster. Retry this file.' })
  const row = pendingTeamDocument(team, meta, people, admin.id)
  const { error: saveError } = await db.from('compliance_documents').insert(row)
  if (saveError?.code === '23505') return { duplicate: true }
  if (saveError) throw createError({ statusCode: 500, statusMessage: 'Could not file the original. Retry this file.' })
  await recordAdminAction(db, admin.id, 'compliance.uploaded', 'compliance_document', row.id, {
    team_id: team.id, participant_id: row.participant_id, document_type: row.document_type, status: row.status,
  })
  return { filed: true, type: row.document_type, subject: people.find((p: any) => p.id === row.participant_id)?.full_name || team.name }
})
