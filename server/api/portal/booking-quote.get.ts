import { serverSupabaseServiceRole } from '#supabase/server'
import { requireAuth } from '../../utils/auth'
import { serviceCapacity } from '../../utils/booking'
import { memberCoverage } from '../../utils/includedTime'
import { membershipIncludesTurf } from '../../utils/teamMembership'

/**
 * GET /api/portal/booking-quote?service_id=single_cage_60&date=2026-10-24
 * What a logged-in customer will pay for a booking, including how much of a
 * member's included cage or turf time it uses. Same math as create-checkout.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const query = getQuery(event)
  const date = String(query.date || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw createError({ statusCode: 400, statusMessage: 'A booking date is required.' })
  const { service } = serviceCapacity(String(query.service_id || ''))
  const supabase = serverSupabaseServiceRole(event)
  const { data: profile } = await (supabase as any).from('profiles')
    .select('membership_status,membership_type,turf_included_daily,membership_discount_code,membership_team_id').eq('id', user.id).single()
  const coverage = await memberCoverage(supabase, user.id, profile, service, date, await membershipIncludesTurf(supabase, profile))
  return {
    amountCents: coverage.amountCents,
    regularCents: service.priceCents,
    includedMinutes: coverage.includedMinutes,
    chargedMinutes: coverage.chargedMinutes,
    includedPeriod: coverage.period,
    includedAllowanceUsed: coverage.allowanceUsed,
    includedLimitReached: coverage.limitReached,
    maxUpcomingIncludedBookings: coverage.maxUpcomingBookings,
  }
})
