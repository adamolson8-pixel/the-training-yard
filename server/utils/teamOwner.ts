import type { H3Event } from 'h3'
import { recordAdminAction } from './adminAudit'
import { sendEmail, emailWrapper } from './email'

/**
 * Creates (or reuses) the login for a new team's owner from the admin Create
 * Team form, and optionally emails them a link to set their password.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

function siteUrl() {
  return String(useRuntimeConfig().public.siteUrl || process.env.URL || 'https://trainingyarddsm.com').replace(/\/$/, '')
}

export async function createTeamOwnerAccount(supabase: any, _event: H3Event, adminId: string, input: {
  fullName: string
  email: string
  phone?: string
  sendSetupEmail: boolean
  teamName: string
}): Promise<{ userId: string; note: string }> {
  const { fullName, email, phone, sendSetupEmail, teamName } = input
  if (fullName.length < 2) throw createError({ statusCode: 400, statusMessage: "Enter the owner's full name." })
  if (!EMAIL_PATTERN.test(email)) throw createError({ statusCode: 400, statusMessage: "Enter a valid email for the owner." })

  // Someone with this email already has an account: make them the owner instead of failing
  const { data: existing } = await supabase.from('profiles').select('id,full_name,email').ilike('email', email.replace(/[\\%_]/g, c => `\\${c}`)).maybeSingle()
  if (existing?.id) {
    return { userId: existing.id, note: `${existing.email} already had an account, so it was made the owner.` }
  }

  // No password here: the owner sets their own from the setup link (or Forgot password)
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })
  if (authError || !authData?.user) {
    throw createError({ statusCode: 400, statusMessage: authError?.message || 'Unable to create the owner account.' })
  }
  const userId = authData.user.id

  // The signup trigger creates the profile row; fill it in, or insert it if the trigger did not run
  await new Promise(resolve => setTimeout(resolve, 500))
  const profileFields = { full_name: fullName, phone: phone || null, role: 'customer' }
  const { data: updated } = await supabase.from('profiles').update(profileFields).eq('id', userId).select('id')
  if (!updated?.length) {
    await supabase.from('profiles').insert({ id: userId, email, ...profileFields })
  }
  await recordAdminAction(supabase, adminId, 'account.created', 'user', userId, { role: 'customer', reason: 'team owner' })

  if (!sendSetupEmail) {
    return { userId, note: `Owner account created for ${email}. No setup email was sent; they can use Forgot password on the login page.` }
  }

  try {
    const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({ type: 'recovery', email })
    const tokenHash = linkData?.properties?.hashed_token
    if (linkError || !tokenHash) throw linkError || new Error('No setup link returned')
    const setupUrl = `${siteUrl()}/api/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=recovery&next=${encodeURIComponent('/reset-password')}`
    const loginUrl = `${siteUrl()}/login`
    const body = `
      <h2 style="margin:0 0 8px;font-size:22px;font-weight:800;color:#111827;">Your team account is ready</h2>
      <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.5;">Hi ${escapeHtml(fullName)},</p>
      <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.5;">The Training Yard set up <strong>${escapeHtml(teamName)}</strong> with you as the team owner. From your team portal you can add coaches, add players and parent emails, and send each family the facility waiver to sign online.</p>
      <p style="margin:20px 0;"><a href="${setupUrl}" style="display:inline-block;background:#d97706;color:#ffffff;font-weight:700;font-size:15px;padding:12px 22px;border-radius:8px;text-decoration:none;">Set your password</a></p>
      <p style="margin:0 0 12px;color:#6b7280;font-size:13px;line-height:1.5;">This link works once and expires soon. If it has expired, go to <a href="${loginUrl}" style="color:#d97706;">${loginUrl}</a>, choose Forgot password, and enter ${escapeHtml(email)}.</p>
      <p style="margin:16px 0 0;font-size:14px;color:#6b7280;">The Training Yard Team</p>`
    await sendEmail({
      to: email,
      subject: `Your ${teamName} team account at The Training Yard`,
      html: emailWrapper('Team Account Ready', body),
      text: `Hi ${fullName},\n\nThe Training Yard set up ${teamName} with you as the team owner. Set your password here: ${setupUrl}\n\nIf the link has expired, go to ${loginUrl}, choose Forgot password, and enter ${email}.\n\nThe Training Yard`,
    })
    return { userId, note: `Owner account created and a password setup email was sent to ${email}.` }
  } catch (error) {
    console.error('[teams] Owner setup email failed:', error)
    return { userId, note: `Owner account created for ${email}, but the setup email did not send. They can use Forgot password on the login page.` }
  }
}
