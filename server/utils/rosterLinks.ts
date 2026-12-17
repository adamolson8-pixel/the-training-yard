import { teamRosterToken } from './teamRegistration'

// Alias keys are insert-only. Even if a team is removed, its link cannot move to
// a different roster. The generic admin settings endpoint cannot edit these keys.
export const ROSTER_LINK_PREFIX = 'roster-link:'

export function rosterSlug(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 50).replace(/^-+|-+$/g, '') || 'Team'
}

export async function reserveRosterLink(db: any, team: { id: string; name: string }, adminCreated: boolean) {
  const base = rosterSlug(team.name)
  // Customer-named teams can be created before checkout finishes. Only staff
  // can claim a plain name. Double hyphens are reserved for unique suffixes.
  const unique = base + '--' + team.id.slice(0, 8)
  for (const slug of adminCreated ? [base, unique] : [unique]) {
    const key = ROSTER_LINK_PREFIX + slug.toLowerCase()
    const { error } = await db.from('system_settings').insert({ key, value: { teamId: team.id, slug } })
    if (!error) return
    if (error.code !== '23505') throw error
    const { data } = await db.from('system_settings').select('value').eq('key', key).maybeSingle()
    if (data?.value?.teamId === team.id) return
  }
  throw new Error('Roster link already reserved')
}

export async function findRosterTeam(db: any, slug: unknown): Promise<string> {
  if (typeof slug !== 'string' || !/^[a-zA-Z0-9-]{1,60}$/.test(slug)) {
    throw createError({ statusCode: 400, message: 'Invalid roster link.' })
  }
  const { data, error } = await db.from('system_settings').select('value')
    .eq('key', ROSTER_LINK_PREFIX + slug.toLowerCase()).maybeSingle()
  if (error) throw createError({ statusCode: 503, message: 'Could not load this roster link.' })
  if (!data?.value?.teamId) throw createError({ statusCode: 404, message: 'This roster link is unavailable.' })
  return data.value.teamId
}

/** Signed links keep working if a short name has not been reserved yet. */
export async function rosterPaths(db: any, teamIds: string[]) {
  const paths = new Map<string, string>()
  if (!teamIds.length) return paths
  const { data, error } = await db.from('system_settings').select('key,value')
    .like('key', ROSTER_LINK_PREFIX + '%').in('value->>teamId', teamIds)
  if (!error) {
    for (const { key, value } of data || []) {
      if (value?.slug && key === ROSTER_LINK_PREFIX + value.slug.toLowerCase() && teamIds.includes(value.teamId)) {
        paths.set(value.teamId, '/join-team/' + encodeURIComponent(value.slug))
      }
    }
  }
  for (const id of teamIds) {
    if (!paths.has(id)) paths.set(id, '/join-team#' + teamRosterToken(id))
  }
  return paths
}
