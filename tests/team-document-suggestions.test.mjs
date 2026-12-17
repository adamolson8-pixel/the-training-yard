import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestTeamDocument } from '../lib/teamDocumentSuggestions.mjs'

const participants = [{ id: 'a', full_name: 'Avery Olson' }, { id: 'b', full_name: 'Sam Jones' }]
const suggest = options => suggestTeamDocument({ participants, teamName: 'Blue Jays', ...options })

test('suggests waiver metadata only from explicit fields', () => {
  const value = suggest({ text: 'Liability waiver\nParticipant: Avery Olson\nTeam: Blue Jays\nPrinted name: Adam Olson\nDate signed: 12/17/2026\nExpiration date: 2027-12-17', filename: 'waiver.pdf' })
  assert.equal(value.documentType, 'waiver')
  assert.equal(value.participantId, 'a')
  assert.equal(value.signerName, 'Adam Olson')
  assert.equal(value.signedAt, '2026-12-17')
  assert.equal(value.expiresAt, '2027-12-17')
  assert.deepEqual(value.warnings, [])
})
test('uses filename fallback and supports team contracts', () => {
  assert.equal(suggest({ filename: 'Avery_Olson_waiver.pdf' }).participantId, 'a')
  assert.equal(suggest({ filename: 'Avery_Olson_waiver.pdf' }).documentType, 'waiver')
  const value = suggest({ text: 'Team contract\nTeam name: Blue Jays' })
  assert.equal(value.documentType, 'contract')
  assert.equal(value.participantId, '')
})
test('rejects ambiguous names and partial names', () => {
  for (const text of ['Waiver Avery Olson Sam Jones', 'Waiver Avery']) {
    const value = suggest({ text })
    assert.equal(value.participantId, '')
    assert.ok(value.warnings.length)
  }
  assert.equal(suggestTeamDocument({ text: 'Waiver Avery Olson', participants: [...participants, { id: 'c', full_name: 'Avery Olson' }] }).participantId, '')
})
test('explicit wrong team blocks participant filing', () => {
  const value = suggest({ text: 'Waiver Avery Olson\nTeam: Red Sox' })
  assert.equal(value.participantId, '')
  assert.equal(value.teamMismatch, true)
  assert.ok(value.warnings.some(message => message.includes('different team')))
})
test('does not infer signature dates from birth dates or generic dates', () => {
  const value = suggest({ text: 'Waiver Avery Olson\nDOB: 01/02/2012\nDate: 12/17/2026\nSignature: Adam Olson' })
  assert.equal(value.signedAt, '')
  assert.equal(value.signerName, '')
})
test('invalid or conflicting dates require review', () => {
  for (const dates of ['Date signed: 02/30/2026', 'Date signed: 12/17/26', 'Date signed: 12/17/2026\nDate signed: 12/18/2026']) {
    const value = suggest({ text: dates })
    assert.equal(value.signedAt, '')
    assert.ok(value.warnings.some(message => message.includes('date')))
  }
})
test('flags unclear types and multiple documents', () => {
  assert.ok(suggest({ text: 'Miscellaneous notes' }).warnings.some(message => message.includes('type is unclear')))
  assert.ok(suggest({ text: 'Waiver #1\fWaiver #2' }).warnings.some(message => message.includes('multiple documents')))
})
