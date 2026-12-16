import { serverSupabaseClient } from '#supabase/server'

/**
 * Signs someone in from a link the site emailed them (e.g. a new team owner's
 * "Set your password" link), then sends them on. Verifying on the server sets
 * the session cookies directly, so it works whether or not the browser already
 * has someone signed in.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const tokenHash = String(query.token_hash || '')
  const type = query.type === 'invite' ? 'invite' : 'recovery'
  const rawNext = String(query.next || '/reset-password')
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/reset-password'
  if (!tokenHash) return sendRedirect(event, '/login?link=invalid', 302)

  const supabase = await serverSupabaseClient(event)
  // Anyone already signed in on this browser is replaced by the link's account
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
  if (error) {
    console.error('[auth/confirm] Link verification failed:', error.message)
    return sendRedirect(event, '/login?link=expired', 302)
  }
  return sendRedirect(event, next, 302)
})
