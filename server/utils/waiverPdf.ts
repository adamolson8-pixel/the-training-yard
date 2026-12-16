import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { sendEmail, emailWrapper } from './email'

/**
 * Signed waiver copy: builds a PDF of the exact waiver text a signer saw, plus
 * the signature record, and emails it to the signer after they sign.
 *
 * The wording here must match what the signing pages show:
 *   - 'release'     = app/components/WaiverText.vue (portal waiver page and membership signup)
 *   - 'participant' = app/pages/team-waiver.vue (team waiver links sent to parents)
 * If either page's waiver wording changes, change it here too.
 */

export type WaiverVariant = 'release' | 'participant'

type Block = { heading?: string; text?: string; bullets?: string[]; bold?: boolean }

const RELEASE_WAIVER: { title: string; blocks: Block[] } = {
  title: 'RELEASE OF LIABILITY, WAIVER OF CLAIMS, ASSUMPTION OF RISK, AND INDEMNITY AGREEMENT',
  blocks: [
    { text: 'Please read carefully. By signing this document, you choose to waive certain legal rights, including the right to sue.', bold: true },
    { heading: '1. ASSUMPTION OF RISK', text: 'I am aware that participating in sports, training, batting cages, and utilizing the synthetic turf and equipment at The Training Yard (the "Facility") involves inherent risks, dangers, and hazards. These include, but are not limited to: being hit by baseballs, softballs, or other equipment; slips, trips, or falls; overexertion; injuries from turf; and contact with other participants or structures. I freely accept and fully assume all such risks, dangers, and hazards and the possibility of personal injury, death, property damage, or loss resulting therefrom.' },
    {
      heading: '2. RELEASE OF LIABILITY, WAIVER OF CLAIMS, AND INDEMNITY',
      text: 'In consideration of being permitted to use the Facility, I hereby agree as follows:',
      bullets: [
        'TO WAIVE ANY AND ALL CLAIMS that I have or may in the future have against The Training Yard, its directors, officers, employees, agents, representatives, volunteers, sponsors, and successors (collectively the "Releasees"), and TO RELEASE THE RELEASEES from any and all liability for any loss, damage, expense, or injury including death that I may suffer, or that my next of kin may suffer, as a result of my use of or presence at the Facility, DUE TO ANY CAUSE WHATSOEVER, INCLUDING NEGLIGENCE, BREACH OF CONTRACT, OR BREACH OF ANY STATUTORY OR OTHER DUTY OF CARE ON THE PART OF THE RELEASEES.',
        'TO HOLD HARMLESS AND INDEMNIFY THE RELEASEES from any and all liability for any damage to property of or personal injury to any third party resulting from my use of or presence at the Facility.',
      ],
    },
    { heading: '3. MEDICAL CONDITION AND TREATMENT', text: 'I confirm that I am in proper physical condition to participate in activities at the Facility. In the event of an emergency, I authorize the Releasees to secure any necessary medical treatment and agree to bear all costs associated with such treatment.' },
    { heading: '4. RULES AND REGULATIONS', text: 'I agree to abide by all facility rules, signage, and staff instructions at all times. The Training Yard reserves the right to revoke my access to the Facility without refund if I fail to comply with these rules.' },
    { heading: '5. MINOR PARTICIPANTS', text: 'I certify that I am the parent or legal guardian of any minor dependents listed on my account or indicated during the booking process. I agree to this release of liability on their behalf and accept full responsibility for their compliance with Facility rules.' },
    { text: 'I CONFIRM THAT I HAVE READ AND UNDERSTOOD THIS AGREEMENT PRIOR TO SIGNING IT, AND I AM AWARE THAT BY SIGNING THIS AGREEMENT I AM WAIVING CERTAIN LEGAL RIGHTS WHICH I OR MY HEIRS, NEXT OF KIN, EXECUTORS, ADMINISTRATORS, AND REPRESENTATIVES MAY HAVE AGAINST THE RELEASEES.', bold: true },
  ],
}

const PARTICIPANT_WAIVER: { title: string; blocks: Block[] } = {
  title: 'TRAINING YARD DSM - LIABILITY WAIVER & RELEASE',
  blocks: [
    { text: 'I understand that athletic training, batting cages, turf, sports equipment, and related activities involve inherent risks of injury. I voluntarily assume those risks for the participant.' },
    { text: 'I release and agree not to sue The Training Yard, its owners, staff, agents, and affiliates for claims arising from participation, including claims involving ordinary negligence to the extent permitted by law.' },
    { text: 'I authorize emergency medical care when reasonably necessary, accept financial responsibility for that care, and agree that the participant will follow facility rules and staff instructions.' },
    { text: "By signing, I represent that I am the participant's parent or legal guardian or otherwise have legal authority to sign on the participant's behalf." },
  ],
}

export interface SignedWaiverCopy {
  variant: WaiverVariant
  signatureId: string
  signedAt: string
  signerName: string
  signerEmail?: string | null
  relationship?: string | null
  participantName: string
  participantDob?: string | null
  teamName?: string | null
  photoConsent?: boolean | null
  /** The exact checkbox statement the signer agreed to. */
  agreementStatement: string
  ipAddress?: string | null
  userAgent?: string | null
  documentVersion?: number | string | null
}

/** Helvetica in pdf-lib only covers WinAnsi, so swap or drop anything outside it. */
function pdfSafe(value: unknown): string {
  return String(value ?? '')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[\r\t]/g, ' ')
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '')
}

function formatCentral(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', dateStyle: 'long', timeStyle: 'long',
  }).format(date)
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const lines: string[] = []
  for (const paragraph of pdfSafe(text).split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) { line = candidate; continue }
      if (line) lines.push(line)
      // A single word longer than the line (rare: a long email or device string)
      let rest = word
      while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
        let cut = rest.length - 1
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--
        lines.push(rest.slice(0, cut))
        rest = rest.slice(cut)
      }
      line = rest
    }
    lines.push(line)
  }
  return lines
}

export async function buildSignedWaiverPdf(copy: SignedWaiverCopy): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle('The Training Yard - Signed Liability Waiver')
  pdf.setAuthor('The Training Yard')
  pdf.setSubject(pdfSafe(`Waiver for ${copy.participantName}`))
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)

  const pageSize: [number, number] = [612, 792] // US Letter
  const margin = 54
  const width = pageSize[0] - margin * 2
  const ink = rgb(0.07, 0.09, 0.15)
  const muted = rgb(0.42, 0.45, 0.5)
  const accent = rgb(0.85, 0.47, 0.02)

  let page: PDFPage = pdf.addPage(pageSize)
  let y = pageSize[1] - margin

  const newPage = () => { page = pdf.addPage(pageSize); y = pageSize[1] - margin }
  const ensure = (height: number) => { if (y - height < margin + 24) newPage() }
  const write = (text: string, opts: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) => {
    const font = opts.font || regular
    const size = opts.size || 10
    const indent = opts.indent || 0
    const lineHeight = size * 1.35
    for (const line of wrap(text, font, size, width - indent)) {
      ensure(lineHeight)
      page.drawText(line, { x: margin + indent, y: y - size, size, font, color: opts.color || ink })
      y -= lineHeight
    }
    y -= opts.gap ?? 6
  }
  const rule = () => {
    ensure(12)
    page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: margin + width, y: y - 4 }, thickness: 0.75, color: rgb(0.85, 0.86, 0.88) })
    y -= 14
  }

  // Header
  write('The Training Yard', { font: bold, size: 20, gap: 0 })
  write('2519 NW 66th Ave, Des Moines, IA 50313  |  info@trainingyarddsm.com  |  trainingyarddsm.com', { size: 9, color: muted, gap: 4 })
  write('Signed Liability Waiver', { font: bold, size: 12, color: accent, gap: 2 })
  rule()

  // Waiver text exactly as shown when signing
  const waiver = copy.variant === 'participant' ? PARTICIPANT_WAIVER : RELEASE_WAIVER
  write(waiver.title, { font: bold, size: 11, gap: 10 })
  for (const block of waiver.blocks) {
    if (block.heading) write(block.heading, { font: bold, size: 10, gap: 2 })
    if (block.text) write(block.text, { font: block.bold ? bold : regular, size: 10, gap: block.bullets ? 4 : 10 })
    for (const bullet of block.bullets || []) {
      const lines = wrap(bullet, regular, 10, width - 14)
      ensure(13.5)
      page.drawText('-', { x: margin + 4, y: y - 10, size: 10, font: regular, color: ink })
      for (const line of lines) {
        ensure(13.5)
        page.drawText(line, { x: margin + 14, y: y - 10, size: 10, font: regular, color: ink })
        y -= 13.5
      }
      y -= 6
    }
    if (block.bullets?.length) y -= 4
  }

  // Signature record
  rule()
  write('SIGNATURE RECORD', { font: bold, size: 11, gap: 8 })
  write(`Agreement: "${copy.agreementStatement}"`, { size: 10, gap: 10 })
  const rows: [string, string][] = [
    ['Participant', copy.participantName],
    ...(copy.participantDob ? [['Participant date of birth', copy.participantDob] as [string, string]] : []),
    ...(copy.teamName ? [['Team', copy.teamName] as [string, string]] : []),
    ['Electronic signature (typed name)', copy.signerName],
    ...(copy.relationship ? [['Relationship to participant', copy.relationship.charAt(0).toUpperCase() + copy.relationship.slice(1)] as [string, string]] : []),
    ...(copy.signerEmail ? [['Signer email', copy.signerEmail] as [string, string]] : []),
    ['Signed', `${formatCentral(copy.signedAt)}`],
    ...(copy.photoConsent !== null && copy.photoConsent !== undefined
      ? [['Optional photo/video consent', copy.photoConsent ? 'Yes' : 'No'] as [string, string]] : []),
    ...(copy.ipAddress ? [['IP address', copy.ipAddress] as [string, string]] : []),
    ...(copy.userAgent ? [['Device / browser', copy.userAgent] as [string, string]] : []),
    ...(copy.documentVersion ? [['Waiver version', String(copy.documentVersion)] as [string, string]] : []),
    ['Signature ID', copy.signatureId],
  ]
  const labelWidth = 170
  for (const [label, value] of rows) {
    const lines = wrap(value || '-', regular, 10, width - labelWidth)
    ensure(13.5 * lines.length)
    page.drawText(pdfSafe(label), { x: margin, y: y - 10, size: 9, font: bold, color: muted })
    for (const line of lines) {
      page.drawText(line, { x: margin + labelWidth, y: y - 10, size: 10, font: regular, color: ink })
      y -= 13.5
    }
    y -= 3
  }
  y -= 8
  write('This waiver was signed electronically on trainingyarddsm.com. It is valid for one year from the signing date. Keep this copy for your records.', { size: 8.5, color: muted })

  // Page numbers
  const pages = pdf.getPages()
  pages.forEach((p, i) => {
    p.drawText(`Page ${i + 1} of ${pages.length}`, { x: margin, y: margin - 20, size: 8, font: regular, color: muted })
  })

  return pdf.save()
}

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

/**
 * Emails the signer a PDF copy of what they signed. Never throws: the waiver is
 * already recorded, so a mail problem must not undo or block the signing.
 * Returns true when the email was handed to the mail provider.
 */
export async function emailSignedWaiverCopy(to: string | null | undefined, copy: SignedWaiverCopy): Promise<boolean> {
  const recipient = String(to || '').trim()
  if (!recipient) return false
  try {
    const pdf = await buildSignedWaiverPdf({ ...copy, signerEmail: copy.signerEmail ?? recipient })
    const safeFile = pdfSafe(copy.participantName).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Participant'
    const body = `
      <h2 style="margin:0 0 8px;font-size:22px;font-weight:800;color:#111827;">Waiver Signed</h2>
      <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.5;">Hi ${escapeHtml(copy.signerName)},</p>
      <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.5;">Thanks for signing The Training Yard liability waiver for <strong>${escapeHtml(copy.participantName)}</strong>${copy.teamName ? ` with <strong>${escapeHtml(copy.teamName)}</strong>` : ''}. A PDF copy of the signed waiver is attached for your records.</p>
      <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.5;">The waiver is good for one year. Questions? Reply to this email or call (515) 441-0528.</p>
      <p style="margin:16px 0 0;font-size:14px;color:#6b7280;">See you at the Yard!<br/>The Training Yard Team</p>`
    await sendEmail({
      to: recipient,
      subject: `Your signed Training Yard waiver: ${pdfSafe(copy.participantName)}`,
      html: emailWrapper('Waiver Signed', body),
      text: `Hi ${copy.signerName},\n\nThanks for signing The Training Yard liability waiver for ${copy.participantName}. A PDF copy is attached for your records. The waiver is good for one year.\n\nThe Training Yard\n2519 NW 66th Ave, Des Moines, IA 50313`,
      attachments: [{ filename: `Training-Yard-Waiver-${safeFile}.pdf`, content: Buffer.from(pdf), contentType: 'application/pdf' }],
    })
    return true
  } catch (error) {
    console.error('[waiver] Signed copy email failed:', error)
    return false
  }
}
