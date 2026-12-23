import { SERVICES } from '../../app/utils/services'
import { benefitsFor, type MemberBenefits } from '../../app/utils/memberBenefits'
import { addFacilityDays, bookingPrice, type serviceCapacity } from './booking'

/**
 * Members' included time (amounts per plan are in app/utils/memberBenefits.ts):
 * - Cage: a number of single-cage minutes per account per day (by booking date).
 * - Turf: a number of turf minutes per account per week, Monday through Sunday
 *   (or per day for members with the profiles.turf_included_daily exception).
 *   Cage-only team memberships don't include turf.
 * Covered minutes are free; anything beyond is charged at the member rate.
 */
type BookingService = ReturnType<typeof serviceCapacity>['service']
type MemberProfile = { membership_status?: string | null; membership_type?: string | null; turf_included_daily?: boolean | null } | null | undefined

export type IncludedCoverage = {
  includedMinutes: number
  chargedMinutes: number
  /** What the customer pays, after included time and any member rate. */
  amountCents: number
  /** Whether the included time resets daily or weekly; null when none applies. */
  period: 'day' | 'week' | null
  /** Included minutes already booked in that day or week. */
  usedMinutes: number
  /** The member has booked all their included time for that day or week. */
  allowanceUsed: boolean
  /** The member already holds the most included cage bookings allowed at a time. */
  limitReached: boolean
  maxUpcomingBookings: number
}

/** Monday and Sunday of the week a facility date falls in. */
export function facilityWeek(date: string) {
  const daysSinceMonday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7
  const monday = addFacilityDays(date, -daysSinceMonday)
  return { monday, sunday: addFacilityDays(monday, 6) }
}

/** Confirmed bookings, plus pending ones whose hold hasn't run out. */
const isLive = (b: any, now: Date) => b.status === 'confirmed' || !b.hold_expires_at || new Date(b.hold_expires_at) > now

/** Included minutes a member has already booked for cages or turf between two booking dates (inclusive). */
export async function includedMinutesUsed(supabase: any, userId: string, units: 'cage_units' | 'turf_units', from: string, to: string, now: Date = new Date()) {
  const { data, error } = await supabase.from('bookings')
    .select('included_minutes,status,hold_expires_at')
    .eq('user_id', userId).gte('booking_date', from).lte('booking_date', to)
    .gt('included_minutes', 0).gt(units, 0)
    .in('status', ['pending', 'confirmed'])
  if (error) throw error
  return (data || []).filter((b: any) => isLive(b, now)).reduce((sum: number, b: any) => sum + Number(b.included_minutes || 0), 0)
}

/** Upcoming (not yet started) cage bookings that use the member's included time: confirmed or still held. */
export async function upcomingIncludedCageBookings(supabase: any, userId: string, now: Date = new Date()) {
  const { data, error } = await supabase.from('bookings')
    .select('status,hold_expires_at')
    .eq('user_id', userId).gt('included_minutes', 0).gt('cage_units', 0).gt('start_at', now.toISOString())
    .in('status', ['pending', 'confirmed'])
  if (error) throw error
  return (data || []).filter((b: any) => isLive(b, now)).length
}

/** Member price for part of a session, from the service of that length (e.g. 30 cage minutes) or pro rata. */
function memberPriceFor(service: BookingService, minutes: number) {
  if (minutes === 0) return 0
  const sameLength = SERVICES.find(s => s.facilityType === service.facilityType && s.durationMinutes === minutes)
  return sameLength ? sameLength.memberPriceCents : Math.round(service.memberPriceCents * minutes / service.durationMinutes)
}

/**
 * How much of a booking a customer's membership covers and what's left to pay.
 * Guests, non-members, inactive members and team services get nothing included.
 */
export async function memberCoverage(
  supabase: any,
  userId: string | null | undefined,
  profile: MemberProfile,
  service: BookingService,
  bookingDate: string,
  includesTurf = true,
  now: Date = new Date(),
): Promise<IncludedCoverage> {
  const benefits: MemberBenefits = benefitsFor(profile?.membership_type)
  const none: IncludedCoverage = {
    includedMinutes: 0,
    chargedMinutes: service.durationMinutes,
    amountCents: bookingPrice(service, profile?.membership_status || 'none', includesTurf),
    period: null,
    usedMinutes: 0,
    allowanceUsed: false,
    limitReached: false,
    maxUpcomingBookings: benefits.maxUpcomingCageBookings,
  }
  if (!userId || profile?.membership_status !== 'active') return none

  const isCage = service.facilityType === 'cage'
  if (!isCage && !(service.facilityType === 'turf' && includesTurf)) return none

  const period = isCage || profile.turf_included_daily ? 'day' as const : 'week' as const
  const week = facilityWeek(bookingDate)
  const usedMinutes = isCage
    ? await includedMinutesUsed(supabase, userId, 'cage_units', bookingDate, bookingDate, now)
    : await includedMinutesUsed(supabase, userId, 'turf_units', period === 'day' ? bookingDate : week.monday, period === 'day' ? bookingDate : week.sunday, now)
  if (isCage && await upcomingIncludedCageBookings(supabase, userId, now) >= benefits.maxUpcomingCageBookings) {
    return { ...none, period, usedMinutes, limitReached: true }
  }

  const allowance = isCage ? benefits.dailyCageMinutes : benefits.weeklyTurfMinutes
  const includedMinutes = Math.min(Math.max(0, allowance - usedMinutes), service.durationMinutes)
  if (includedMinutes === 0) return { ...none, period, usedMinutes, allowanceUsed: true }
  const chargedMinutes = service.durationMinutes - includedMinutes
  return { ...none, period, usedMinutes, includedMinutes, chargedMinutes, amountCents: memberPriceFor(service, chargedMinutes) }
}
