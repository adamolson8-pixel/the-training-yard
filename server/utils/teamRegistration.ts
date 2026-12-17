import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { ageOn } from './membershipSignup'

const CODE_LIFETIME = 10 * 60_000
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/

// Derive a private, purpose-specific key. Only invite tokens ever leave the server.
function digest(purpose: string, ...values: string[]) {
  const config = useRuntimeConfig().supabase
  const secret = config.secretKey || config.serviceKey
  if (!secret) throw createError({ statusCode: 503, message: 'Team signup is unavailable.' })
  const key = createHmac('sha256', secret).update('training-yard/roster/v1').digest()
  return createHmac('sha256', key).update(JSON.stringify([purpose, ...values])).digest()
}

function matches(a: string, b: string) {
  const input = Buffer.from(a)
  const expected = Buffer.from(b)
  return input.length === expected.length && timingSafeEqual(input, expected)
}

export function teamRosterToken(teamId: string) {
  return teamId + '.' + digest('invite', teamId).toString('base64url')
}

export function registrationTeam(token: unknown) {
  const id = typeof token === 'string' ? token.slice(0, 36) : ''
  if (typeof token !== 'string' || token.length !== 80 || !UUID.test(id) || !matches(token, teamRosterToken(id))) {
    throw createError({ statusCode: 400, message: 'This link is invalid. Ask your coach for the team’s roster link.' })
  }
  return id
}

export function rosterName(input: unknown) {
  return typeof input === 'string' ? input.trim().normalize('NFC').replace(/\s+/g, ' ') : ''
}

export function registrationDetails(body: any, today: string) {
  const playerName = rosterName(body.playerName)
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const dateOfBirth = typeof body.dateOfBirth === 'string' ? body.dateOfBirth : ''
  const relationship: string = body.relationship
  const invalid = (message: string) => { throw createError({ statusCode: 400, message }) }
  if (playerName.length < 2 || playerName.length > 120) invalid('Enter the player’s full name.')
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) invalid('Enter one valid email address.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || dateOfBirth < '1900-01-01' || dateOfBirth > today ||
    !Number.isFinite(Date.parse(dateOfBirth)) || new Date(dateOfBirth).toISOString().slice(0, 10) !== dateOfBirth) invalid('Enter a valid date of birth.')
  if (!['parent', 'self'].includes(relationship)) invalid('Choose who is signing.')
  if (relationship !== 'parent' && ageOn(dateOfBirth, today) < 18) invalid('A parent or legal guardian must sign for a player under 18.')
  return { playerName, email, dateOfBirth, relationship }
}

type Details = ReturnType<typeof registrationDetails>

// The emailed code is valid only for these details, on this team, for ten minutes.
// No pending player or contact information is stored before email verification.
function emailCode(teamId: string, details: Details, challenge: string) {
  const bytes = digest('email', teamId, details.playerName, details.email, details.dateOfBirth, details.relationship, challenge)
  return String(bytes.readUIntBE(0, 6) % 100_000_000).padStart(8, '0')
}

export function registrationChallenge(teamId: string, details: Details) {
  const challenge = Date.now() + '.' + randomBytes(16).toString('hex')
  return { challenge, code: emailCode(teamId, details, challenge) }
}

export function checkRegistrationCode(teamId: string, details: Details, challenge: unknown, code: unknown) {
  const issued = typeof challenge === 'string' && /^\d{13}\.[a-f0-9]{32}$/.test(challenge) ? Number(challenge.slice(0, 13)) : 0
  const elapsed = Date.now() - issued
  if (elapsed < 0 || elapsed >= CODE_LIFETIME || typeof challenge !== 'string' || typeof code !== 'string' ||
    !/^\d{8}$/.test(code) || !matches(code, emailCode(teamId, details, challenge))) {
    throw createError({ statusCode: 400, message: 'Check your email code or request a new one. Codes expire after 10 minutes.' })
  }
}

// Match the roster importer’s team + name rule. A stable UUID also makes simultaneous
// submissions for a new player collide at the database instead of adding two rows.
export function registrationPlayerId(teamId: string, name: string) {
  const bytes = digest('player', teamId, rosterName(name).toLowerCase())
  bytes[6] = (bytes[6]! & 0x0f) | 0x80
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-')
}

// Never infer authority over an existing player from a name, team link or DOB alone.
export function matchingParticipant(roster: any[], details: Details) {
  const matches = roster.filter(row => rosterName(row.full_name).toLowerCase() === details.playerName.toLowerCase())
  if (!matches.length) return null
  const player = matches[0]
  if (matches.length !== 1 || player.status !== 'active' || player.guardian_email?.trim().toLowerCase() !== details.email ||
    (player.date_of_birth && player.date_of_birth !== details.dateOfBirth)) {
    throw createError({ statusCode: 409, message: 'We couldn’t match these details safely. Ask your coach to check the roster and send a private waiver link.' })
  }
  return player
}

// Short per-worker limits slow repeated mail requests and code guesses. Verification
// itself is stateless so the user may finish on another serverless worker.
const attempts = new Map<string, { count: number; until: number }>()
export function limitRegistrationAttempts(action: 'code' | 'join', ip: string, email: string) {
  const now = Date.now()
  for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key)
  function limit(value: string, max: number) {
    const key = digest(action, value).toString('hex')
    const entry = attempts.get(key) || { count: 0, until: now + CODE_LIFETIME }
    if (++entry.count > max || attempts.size > 10000) throw createError({ statusCode: 429, message: 'Too many attempts. Please wait 10 minutes and try again.' })
    attempts.set(key, entry)
  }
  limit(ip, action === 'code' ? 40 : 100)
  limit(email, action === 'code' ? 5 : 12)
}
