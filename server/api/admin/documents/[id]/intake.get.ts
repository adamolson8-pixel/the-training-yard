import { serverSupabaseServiceRole } from '#supabase/server'
import { requireAdmin } from '../../../../utils/auth'
import { documentTeam } from '../../../../utils/documentTeam'
import { getTeamUpload } from '../../../../utils/teamDocumentIntake'

export default defineEventHandler(async event => {
  await requireAdmin(event)
  setHeader(event, 'Cache-Control', 'no-store')
  const db = serverSupabaseServiceRole(event)
  const team = await documentTeam(event, db)
  const doc = await getTeamUpload(db, getRouterParam(event, 'id'), team?.id)
  const { data: waiver } = await (db as any).from('waiver_documents').select('id,version,title')
    .eq('slug', 'facility-liability-release').eq('active', true).order('version', { ascending: false }).limit(1).maybeSingle()
  return { waiver, transcript: doc.notes || '', filename: doc.original_filename, status: doc.status, updatedAt: doc.updated_at }
})
