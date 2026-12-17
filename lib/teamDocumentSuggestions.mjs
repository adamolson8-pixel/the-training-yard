// Suggestions are metadata for human review, never evidence of signature or consent.
const normalized = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const containsName = (source, name) => {
  const needle = normalized(name)
  return needle.split(' ').length >= 2 && (` ${source} `).includes(` ${needle} `)
}

function dateValue(value) {
  const match = value.trim().match(/^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))$/)
  if (!match) return ''
  const [year, month, day] = match[1] ? [+match[1], +match[2], +match[3]] : [+match[6], +match[4], +match[5]]
  const date = new Date(Date.UTC(year, month - 1, day))
  return year >= 1900 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : ''
}

export function suggestTeamDocument({ text = '', filename = '', teamName = '', participants = [] } = {}) {
  text = String(text || '')
  filename = String(filename || '')
  const warnings = []
  const result = { teamMismatch: false, documentType: 'other', participantId: '', title: filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded document', signerName: '', signedAt: '', expiresAt: '', warnings }
  const types = source => [ /\b(waiver|release of liability|liability release)\b/i.test(source), /\b(contract|agreement)\b/i.test(source) ]
  let [waiver, contract] = types(text)
  if (!waiver && !contract) [waiver, contract] = types(filename.replaceAll('_', ' '))
  // Waivers commonly contain the word agreement; an explicit contract heading is a conflict.
  if (waiver) result.documentType = 'waiver'
  else if (contract) result.documentType = 'contract'
  else warnings.push('Document type is unclear. Review the filing category.')
  if (waiver && /\bcontract\b/i.test(text)) warnings.push('Multiple document types detected. Review whether this file should be split.')
  if ((text.match(/\b(?:waiver|contract)\s*(?:#|number\s*:)\s*\S+/gi) || []).length > 1 || (text.match(/^\s*(?:liability )?(?:waiver|contract)\s*$/gim) || []).length > 1 || /\f|\b(?:document|form)\s+2\b/i.test(text)) warnings.push('This file may contain multiple documents. Review every page.')

  const body = normalized(text), nameFromFile = normalized(filename)
  let matches = participants.filter(person => containsName(body, person.full_name))
  if (!matches.length) matches = participants.filter(person => containsName(nameFromFile, person.full_name))
  if (matches.length === 1 && result.documentType !== 'contract') result.participantId = String(matches[0].id)
  else if (matches.length > 1) warnings.push('Multiple roster participants match. Select the correct participant manually.')
  if (result.documentType === 'waiver' && !result.participantId) warnings.push('Waiver has no unique participant match in the selected team.')

  const teamFields = [...text.matchAll(/^\s*(?:team|team name)\s*:\s*([^\r\n]+)$/gim)].map(match => match[1].trim())
  if (teamName && teamFields.some(name => normalized(name) !== normalized(teamName))) {
    result.participantId = ''
    result.teamMismatch = true
    warnings.push('The document names a different team. Verify the selected team before filing.')
  }
  const signerFields = [...text.matchAll(/^\s*(?:printed (?:signer(?:'s)? )?name|signer(?:'s)? (?:printed )?name|parent\/guardian (?:printed )?name)\s*:\s*([^\r\n]+)$/gim)].map(match => match[1].trim()).filter(name => /^[\p{L}][\p{L}\s.'’-]+$/u.test(name) && name.split(/\s+/).length >= 2)
  const signers = [...new Set(signerFields)]
  if (signers.length === 1) result.signerName = signers[0]
  else if (signers.length > 1) warnings.push('Multiple printed signer names found. Review manually.')
  for (const [field, label] of [['signedAt', '(?:date signed|signed (?:on|date)|signature date)'], ['expiresAt', '(?:expiration date|expiry date|expires(?: on)?)']]) {
    const raw = [...text.matchAll(new RegExp(`^\\s*${label}\\s*:\\s*([^\\r\\n]+)$`, 'gim'))].map(match => match[1].trim())
    const values = [...new Set(raw.map(dateValue).filter(Boolean))]
    if (values.length === 1 && raw.every(value => dateValue(value))) result[field] = values[0]
    else if (raw.length) warnings.push(`The ${field === 'signedAt' ? 'signature' : 'expiration'} date is ambiguous or invalid. Review manually.`)
  }
  return result
}
