// Synthetic records only. Run: node --test tests/roster-links.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
const { ROSTER_LINK_PREFIX, rosterSlug, reserveRosterLink, findRosterTeam, rosterPaths } = jiti('../server/utils/rosterLinks.ts')
const { teamRosterToken, registrationTeam } = jiti('../server/utils/teamRegistration.ts')
globalThis.useRuntimeConfig = () => ({ supabase: { secretKey: 'synthetic-roster-link-test-secret' } })
globalThis.createError = options => Object.assign(new Error(options.message || options.statusMessage), options)

const first = { id: '11111111-1111-4111-8111-111111111111', name: 'UFA' }
const second = { id: '22222222-2222-4222-8222-222222222222', name: 'UFA' }

function settingsStore({ readError = null, insertError = null } = {}) {
  const rows = new Map()
  let reads = 0
  const db = {
    rows,
    get reads() { return reads },
    from(table) {
      assert.equal(table, 'system_settings')
      return {
        async insert(row) {
          // Yield before the atomic unique-key check so parallel calls overlap.
          await Promise.resolve()
          if (insertError) return { error: insertError }
          if (rows.has(row.key)) return { error: { code: '23505' } }
          rows.set(row.key, structuredClone(row))
          return { error: null }
        },
        select() {
          reads++
          return {
            eq(field, key) {
              assert.equal(field, 'key')
              return { async maybeSingle() { return { data: readError ? null : rows.get(key) || null, error: readError } } }
            },
            like(field, pattern) {
              assert.equal(field, 'key')
              assert.equal(pattern, ROSTER_LINK_PREFIX + '%')
              return {
                async in(field, ids) {
                  assert.equal(field, 'value->>teamId')
                  return { data: readError ? null : [...rows.values()].filter(row => row.key.startsWith(ROSTER_LINK_PREFIX) && ids.includes(row.value.teamId)), error: readError }
                },
              }
            },
          }
        },
      }
    },
  }
  return db
}

test('staff-created aliases resolve case insensitively and preserve display casing', async () => {
  const db = settingsStore()
  await reserveRosterLink(db, first, true)
  for (const slug of ['UFA', 'ufa', 'uFa']) assert.equal(await findRosterTeam(db, slug), first.id)
  assert.equal((await rosterPaths(db, [first.id])).get(first.id), '/join-team/UFA')
  assert.equal(rosterSlug('  Élite / UFA!  '), 'Elite-UFA')
})

test('concurrent same-name teams cannot steal a plain alias', async () => {
  const db = settingsStore()
  await Promise.all([reserveRosterLink(db, first, true), reserveRosterLink(db, second, true)])
  const owner = await findRosterTeam(db, 'ufa')
  assert([first.id, second.id].includes(owner))
  const loser = owner === first.id ? second : first
  assert.equal(await findRosterTeam(db, `ufa--${loser.id.slice(0, 8)}`), loser.id)
  await reserveRosterLink(db, loser, true)
  assert.equal(await findRosterTeam(db, 'UFA'), owner)
  assert.equal(db.rows.size, 2)
})

test('duplicate creation converges without changing the original alias or path', async () => {
  const db = settingsStore()
  await Promise.all(Array.from({ length: 8 }, () => reserveRosterLink(db, first, true)))
  const before = (await rosterPaths(db, [first.id])).get(first.id)
  await reserveRosterLink(db, { ...first, name: 'ufa' }, true)
  assert.equal(db.rows.size, 1)
  assert.equal((await rosterPaths(db, [first.id])).get(first.id), before)
  assert.equal(before, '/join-team/UFA')
})

test('invalid slugs fail before lookup and unknown valid slugs fail closed', async () => {
  const db = settingsStore()
  for (const slug of [undefined, null, 42, [], '', 'a'.repeat(61), '../UFA', 'UFA?', 'UFA#token', 'UFA team', 'UFA%2Fother']) {
    await assert.rejects(findRosterTeam(db, slug), { statusCode: 400 })
  }
  assert.equal(db.reads, 0)
  await assert.rejects(findRosterTeam(db, 'Unknown-Team'), { statusCode: 404 })
  await assert.rejects(findRosterTeam(settingsStore({ readError: { code: 'offline' } }), 'UFA'), { statusCode: 503 })
})

test('self-service teams receive a suffix and leave the plain name available for staff', async () => {
  const db = settingsStore()
  await reserveRosterLink(db, second, false)
  assert.equal(await findRosterTeam(db, 'UFA--22222222'), second.id)
  await assert.rejects(findRosterTeam(db, 'UFA'), { statusCode: 404 })
  await reserveRosterLink(db, first, true)
  assert.equal(await findRosterTeam(db, 'UFA'), first.id)
  assert.equal((await rosterPaths(db, [second.id])).get(second.id), '/join-team/UFA--22222222')
})

test('unreserved teams use stable signed fallback links scoped to the team', async () => {
  const db = settingsStore()
  await reserveRosterLink(db, first, true)
  const paths = await rosterPaths(db, [first.id, second.id])
  assert.equal(paths.size, 2)
  assert.equal(paths.get(first.id), '/join-team/UFA')
  assert.equal(paths.get(second.id), '/join-team#' + teamRosterToken(second.id))
  assert.equal(registrationTeam(paths.get(second.id).split('#')[1]), second.id)
  assert.equal((await rosterPaths(db, [second.id])).get(second.id), paths.get(second.id))
  assert.equal((await rosterPaths(db, [])).size, 0)
  const unavailable = await rosterPaths(settingsStore({ readError: { code: 'offline' } }), [first.id])
  assert.equal(unavailable.get(first.id), '/join-team#' + teamRosterToken(first.id))
})

test('unexpected insertion errors propagate without creating or replacing an alias', async () => {
  const failure = { code: 'offline', message: 'Synthetic store unavailable' }
  const db = settingsStore({ insertError: failure })
  await assert.rejects(reserveRosterLink(db, first, true), error => error === failure)
  assert.equal(db.rows.size, 0)
})
