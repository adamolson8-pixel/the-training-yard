import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createJiti } from 'jiti'
import { MAX_FILE_SIZE, MAX_TRANSCRIPT, teamFileType } from '../lib/teamDocumentFiles.mjs'

const { teamUploadInfo, matchesTeamUpload, pendingTeamDocument, checkUploadReview, getTeamUpload } =
  createJiti(import.meta.url)('../server/utils/teamDocumentIntake.ts')
globalThis.createError = options => Object.assign(new Error(options.statusMessage), options)

const bytes = Buffer.from('%PDF-1.7 test')
const team = { name: 'West', id: 'west' }
const fields = { filename: 'liability-waiver.pdf', size: bytes.length, hash: createHash('sha256').update(bytes).digest('hex'),
  mime: 'application/pdf', text: 'Liability Waiver\nPlayer: Sam Example\nPrinted name: Pat Example\nDate signed: 12/12/2026' }
const meta = teamUploadInfo(team.id, fields)

test('same-team retries reuse an immutable document ID and path, other teams are separate', () => {
  const retry = teamUploadInfo('west', { ...fields, filename: 'again.pdf' })
  assert.equal(meta.id, retry.id)
  assert.equal(meta.path, retry.path)
  assert.notEqual(meta.id, teamUploadInfo('east', fields).id)
  assert.match(meta.id, /^[a-f\d]{8}-[a-f\d]{4}-8[a-f\d]{3}-a[a-f\d]{3}-[a-f\d]{12}$/)
  assert.ok(!meta.path.includes(fields.filename))
})

test('only matching originals of supported size and type can be filed', () => {
  assert.ok(matchesTeamUpload(meta, bytes))
  assert.ok(!matchesTeamUpload(meta, Buffer.from('%PDF-1.7 fake')))
  assert.ok(!matchesTeamUpload({ ...meta, mime: 'image/jpeg' }, bytes))
  assert.equal(teamFileType([255, 216, 255]), 'image/jpeg')
  assert.equal(teamFileType([137, 80, 78, 71, 13, 10, 26, 10]), 'image/png')
  assert.equal(teamFileType(Buffer.from('<script>')), '')
  for (const bad of [{ filename: '../x' }, { hash: 'not-a-hash' }, { size: MAX_FILE_SIZE + 1 }, { size: 0 }, { mime: 'text/html' }, { text: 'a'.repeat(MAX_TRANSCRIPT + 1) }]) {
    assert.throws(() => teamUploadInfo('west', { ...fields, ...bad }), { statusCode: 400 })
  }
})

test('only an active player in the selected team can match, transcription never grants clearance', () => {
  const person = { full_name: 'Sam Example', status: 'active', team_id: team.id, id: 'player' }
  const others = [{ ...person, id: 'inactive', status: 'removed' }, { ...person, team_id: 'east', id: 'other' }]
  const row = pendingTeamDocument(team, meta, [person, ...others], 'admin')
  assert.equal(row.participant_id, person.id)
  assert.equal(row.team_id, team.id)
  assert.equal(row.notes, meta.text)
  assert.equal(row.status, 'pending')
  assert.equal(row.document_type, 'waiver')
  assert.equal(row.signer_name, null)
  assert.equal(row.signed_at, null)
  assert.equal(row.expires_at, null)
  assert.equal(pendingTeamDocument(team, meta, others, 'admin').entity_type, 'team')
  assert.equal(pendingTeamDocument(team, { ...meta, text: 'Team contract' }, [person], 'admin').status, 'pending')
})

test('review requires affirmative confirmation and real signature details for clearance', () => {
  const good = { title: 'Contract', confirmed: 'true', document_type: 'contract', entity_type: 'team', status: 'signed',
    signer_name: 'Pat Example', signed_at: '2026-12-12' }
  checkUploadReview(good)
  for (const bad of [{ confirmed: 'false' }, { signed_at: '2026-02-29' }, { signer_name: ' ' }, { entity_type: 'participant' },
    { signed_at: '' }, { expires_at: '2025-01-31' }, { status: 'active' }]) {
    assert.throws(() => checkUploadReview({ ...good, ...bad }), { statusCode: 400 })
  }
  checkUploadReview({ ...good, document_type: 'other', status: 'active', signer_name: '', signed_at: '' })
})

test('admin review lookup requires the correct team and intake path', async () => {
  const mock = { from() { return this }, select() { return this }, eq(name, value) { this[name] = value; return this },
    maybeSingle() { return { data: this.team_id === 'west' ? { team_id: 'west', storage_path: meta.path } : null } } }
  assert.equal((await getTeamUpload(mock, meta.id, 'west')).storage_path, meta.path)
  await assert.rejects(getTeamUpload(mock, meta.id, 'east'), { statusCode: 404 })
  await assert.rejects(getTeamUpload(mock, meta.id), { statusCode: 400 })
})
