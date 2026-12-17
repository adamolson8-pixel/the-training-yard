import type { H3Event } from 'h3'

/** Only an absent team parameter opens the global admin view. */
export async function documentTeam(event: H3Event, supabase: any) {
  const { team } = getQuery(event)
  if (team === undefined) return null
  if (typeof team !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(team)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid team.' })
  }
  const { data, error } = await supabase.from('teams').select('id,name,organization_name').eq('id', team).maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: 'Unable to load team.' })
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Team not found.' })
  return data
}
