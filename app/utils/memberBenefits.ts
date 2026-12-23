/**
 * What each membership includes, used by the booking rules (server/utils/includedTime.ts)
 * and by the plan descriptions, so the site can't promise something booking doesn't give.
 *
 * - Individual: one cage for 1 hour a day, plus 1 hour of turf a week.
 * - Family: two cages for 1 hour each a day (2 cage hours, at the same time or
 *   separately), plus 1 hour of turf a week. Shared by the household.
 *
 * Weeks run Monday through Sunday. maxUpcomingCageBookings caps how many
 * included cage bookings a member can hold at a time.
 *
 * Staff can give one member a turf hour every day instead of every week with
 * profiles.turf_included_daily.
 */
export type MemberBenefits = { dailyCageMinutes: number; weeklyTurfMinutes: number; maxUpcomingCageBookings: number }

export const MEMBER_BENEFITS: Record<'individual' | 'family', MemberBenefits> = {
  individual: { dailyCageMinutes: 60, weeklyTurfMinutes: 60, maxUpcomingCageBookings: 3 },
  family: { dailyCageMinutes: 120, weeklyTurfMinutes: 60, maxUpcomingCageBookings: 6 },
}

export const isFamilyMembership = (membershipType?: string | null) => String(membershipType || '').startsWith('family')

/** Benefits for a profile's membership_type; anything that isn't a family plan gets the individual ones. */
export function benefitsFor(membershipType?: string | null): MemberBenefits {
  return isFamilyMembership(membershipType) ? MEMBER_BENEFITS.family : MEMBER_BENEFITS.individual
}

/** Plan description lines for the included time. */
export const PLAN_CAGE_TEXT = {
  individual: 'One cage for 1 hour every day',
  family: 'Two cages for 1 hour each, every day',
}
export const PLAN_TURF_TEXT = '1 hour of turf every week'
export const DAILY_TURF_TEXT = '1 hour of turf every day'
