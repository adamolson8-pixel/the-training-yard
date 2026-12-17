import { ROSTER_LINK_PREFIX } from '../../utils/rosterLinks'
import { serverSupabaseServiceRole } from '#supabase/server'
import { requireAdmin } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const supabase = serverSupabaseServiceRole(event)
  const body = await readBody(event)

  const { key, value } = body

  if (typeof key !== 'string' || !key || value === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'Key and value are required' })
  }

  if (key.toLowerCase().startsWith(ROSTER_LINK_PREFIX)) {
    throw createError({ statusCode: 403, statusMessage: 'Roster links are reserved during team creation.' })
  }

  const { data, error } = await (supabase as any)
    .from('system_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() })
    .select()
    .single()

  if (error) {
    throw createError({ statusCode: 500, statusMessage: 'Failed to update setting' })
  }

  return data
})
