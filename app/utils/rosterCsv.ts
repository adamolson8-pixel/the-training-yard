/** Roster rows a coach or admin can upload in bulk. */
export interface RosterRow {
  full_name: string
  guardian_email: string
  guardian_name: string
  date_of_birth: string
  guardian_relationship: string
}

export const ROSTER_TEMPLATE_CSV = 'Player name,Parent/guardian email,Parent/guardian name,Date of birth,Relationship\nJordan Smith,parent@example.com,Pat Smith,2015-04-12,Parent\n'

/** Splits CSV text into rows of cells, honoring quoted cells with commas, quotes and line breaks. */
function splitCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(Boolean))
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '')
const FIELDS: Record<string, string[]> = {
  full_name: ['playername', 'player', 'participantname', 'participant', 'athletename', 'athlete', 'fullname', 'name', 'childname', 'studentname'],
  first_name: ['firstname', 'playerfirstname', 'first'],
  last_name: ['lastname', 'playerlastname', 'last'],
  guardian_email: ['parentguardianemail', 'guardianemail', 'parentemail', 'parentsemail', 'email', 'emailaddress', 'contactemail'],
  guardian_name: ['parentguardianname', 'guardianname', 'parentname', 'parent', 'guardian', 'contactname'],
  date_of_birth: ['dateofbirth', 'dob', 'birthdate', 'birthday'],
  guardian_relationship: ['relationship', 'relation', 'guardianrelationship'],
}

/** Accepts YYYY-MM-DD or M/D/YYYY; anything else is dropped rather than guessed. */
function isoDate(value: string) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (!m) return ''
  const year = m[3].length === 2 ? `20${m[3]}` : m[3]
  return `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
}

/** Reads an uploaded roster CSV. The header row decides which column is which. */
export function parseRosterCsv(text: string): { rows: RosterRow[]; problems: string[] } {
  const table = splitCsv(text.replace(/^﻿/, ''))
  if (!table.length) return { rows: [], problems: ['The file is empty.'] }
  const header = table[0].map(norm)
  const col: Record<string, number> = {}
  for (const [field, names] of Object.entries(FIELDS)) {
    const index = header.findIndex(h => names.includes(h))
    if (index >= 0) col[field] = index
  }
  if (col.full_name === undefined && col.first_name === undefined) {
    return { rows: [], problems: ['Add a header row with a "Player name" column (or "First name" and "Last name"). Download the template to see the layout.'] }
  }
  const rows: RosterRow[] = [], problems: string[] = []
  table.slice(1).forEach((cells, i) => {
    const get = (field: string) => (col[field] === undefined ? '' : cells[col[field]] || '').trim()
    const name = get('full_name') || [get('first_name'), get('last_name')].filter(Boolean).join(' ')
    const line = i + 2
    if (name.length < 2) { problems.push(`Row ${line}: no player name, will be skipped.`); return }
    let email = get('guardian_email').toLowerCase()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { problems.push(`Row ${line} (${name}): "${email}" isn't a valid email, so this player will be added without one.`); email = '' }
    const rawDob = get('date_of_birth')
    const dob = isoDate(rawDob)
    if (rawDob && !dob) problems.push(`Row ${line} (${name}): date of birth "${rawDob}" wasn't read; use YYYY-MM-DD or M/D/YYYY.`)
    rows.push({ full_name: name, guardian_email: email, guardian_name: get('guardian_name'), date_of_birth: dob, guardian_relationship: get('guardian_relationship') })
  })
  return { rows, problems }
}
