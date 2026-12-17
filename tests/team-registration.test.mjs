// Run with node --test tests/*.test.mjs after npm ci. All records below are synthetic.
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url)
const {
  teamRosterToken, registrationTeam, registrationDetails, registrationPlayerId, registrationChallenge,
  checkRegistrationCode, matchingParticipant,
} = jiti('../server/utils/teamRegistration.ts')
const { documentTeam } = jiti('../server/utils/documentTeam.ts')
globalThis.useRuntimeConfig = () => ({ supabase: { secretKey: 'local-test-key' } })
globalThis.createError = options => Object.assign(new Error(options.message || options.statusMessage), options)
globalThis.getQuery = event => event.query
const team = randomUUID(), other = randomUUID()
const today = '2026-12-17'
const child = { playerName: 'Casey Test', dateOfBirth: '2015-01-30', relationship: 'parent', email: 'parent@example.test' }

test('only omitted team scope is global, and unknown teams fail closed', async () => {
  assert.equal(await documentTeam({ query: {} }, {}), null)
  for (const input of [null, '', 'invalid', [team, other]]) {
    await assert.rejects(documentTeam({ query: { team: input } }, {}), { statusCode: 400 })
  }
  const db = { from() { return this }, select() { return this }, eq(field, value) { assert.equal(field, 'id'); this.id = value; return this },
    maybeSingle() { return { data: this.id === team ? { id: team } : null } } }
  assert.equal((await documentTeam({ query: { team } }, db)).id, team)
  await assert.rejects(documentTeam({ query: { team: other } }, db), { statusCode: 404 })
})

test('team links cannot be swapped and a code verifies only the submitted player and signer email', () => {
  const token = teamRosterToken(team)
  assert.equal(registrationTeam(token), team)
  assert.throws(() => registrationTeam(other + token.slice(36)))
  assert.throws(() => registrationTeam(team))
  const { challenge, code } = registrationChallenge(team, child)
  checkRegistrationCode(team, child, challenge, code)
  assert.throws(() => checkRegistrationCode(other, child, challenge, code))
  for (const change of [{ email: 'other@example.test' }, { dateOfBirth: '2000-01-01' }, { playerName: 'Other Test' }, { relationship: 'self' }]) {
    assert.throws(() => checkRegistrationCode(team, { ...child, ...change }, challenge, code))
  }
  const now = Date.now
  try {
    Date.now = () => now() + 11 * 60_000
    assert.throws(() => checkRegistrationCode(team, child, challenge, code))
  } finally { Date.now = now }
})

test('the 18th birthday is the first day a player can sign for themselves', () => {
  const self = { ...child, relationship: 'self' }
  assert.throws(() => registrationDetails({ ...self, dateOfBirth: '2008-12-18' }, today))
  assert.equal(registrationDetails({ ...self, dateOfBirth: '2008-12-17' }, today).relationship, 'self')
  assert.throws(() => registrationDetails({ ...child, dateOfBirth: '2010-02-31' }, today))
  assert.throws(() => registrationDetails({ ...child, email: 'one@example.org,two@example.org' }, today))
})

test('same-team repeats converge, siblings stay separate and mismatched or inactive records cannot be claimed', () => {
  const player = { full_name: ' Casey  TEST ', status: 'active', guardian_email: child.email, date_of_birth: child.dateOfBirth }
  assert.equal(registrationPlayerId(team, player.full_name), registrationPlayerId(team, child.playerName))
  assert.notEqual(registrationPlayerId(other, child.playerName), registrationPlayerId(team, child.playerName))
  assert.equal(matchingParticipant([player], child), player)
  assert.equal(matchingParticipant([player], { ...child, playerName: 'Taylor Test' }), null)
  for (const change of [{ status: 'inactive' }, { guardian_email: null }, { guardian_email: 'other@example.test' }, { date_of_birth: '2010-01-01' }]) {
    assert.throws(() => matchingParticipant([{ ...player, ...change }], child))
  }
  assert.throws(() => matchingParticipant([player, player], child))
})
