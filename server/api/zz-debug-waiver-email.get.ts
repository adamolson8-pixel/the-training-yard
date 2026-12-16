// TEMPORARY diagnostic for PR #27 preview. Delete before merge.
import { sendEmail } from '../utils/email'
import { buildSignedWaiverPdf } from '../utils/waiverPdf'

export default defineEventHandler(async (event) => {
  if (getQuery(event).key !== '2aa4c5857684b8dd0a540d1670e52256') throw createError({ statusCode: 404 })
  const config = useRuntimeConfig()
  const out: Record<string, unknown> = {
    resend: Boolean(config.resendApiKey || process.env.NUXT_RESEND_API_KEY || process.env.RESEND_API_KEY),
    smtpHost: config.smtpHost || process.env.SMTP_HOST || null,
    smtpUser: Boolean(config.smtpUser || process.env.SMTP_USER),
    smtpPass: Boolean(config.smtpPass || process.env.SMTP_PASS),
    context: process.env.CONTEXT || null,
  }
  try {
    const pdf = await buildSignedWaiverPdf({ variant: 'participant', signatureId: 'debug', signedAt: new Date().toISOString(), signerName: 'Debug', participantName: 'Debug', agreementStatement: 'debug' })
    out.pdfBytes = pdf.length
    await sendEmail({ to: 'adam+tytest@heartlandroofingandsiding.com', subject: 'Training Yard preview email test', html: '<p>Preview test with PDF attached.</p>', attachments: [{ filename: 'test.pdf', content: Buffer.from(pdf), contentType: 'application/pdf' }] })
    out.sent = true
  } catch (error: any) {
    out.error = String(error?.message || error).slice(0, 400)
  }
  return out
})
