import { getServiceById } from '../../app/utils/services'
import {
  DATE_PATTERN,
  OPENING_HOUR,
  LAST_START_HOUR,
  CLOSING_HOUR,
  FACILITY_TIME_ZONE,
  addFacilityDays as addFacilityDaysRaw,
  facilityInstant,
  normalizeTime as normalizeTimeRaw,
} from '../../lib/facilityTime.mjs'
import { blockCapacity as blockCapacityRaw, FACILITY_CAPACITY } from '../../lib/facilityResources.mjs'

export { FACILITY_TIME_ZONE, OPENING_HOUR, LAST_START_HOUR, CLOSING_HOUR }

// Facility layout: the building (60'x100') is half turf, half batting cages.
// ONE turf field (60'x50') + FOUR cages. There is no second turf half.
export const CAGE_CAPACITY = FACILITY_CAPACITY.cageUnits
export const TURF_CAPACITY = FACILITY_CAPACITY.turfUnits

export function serviceCapacity(serviceId: string) {
  const service = getServiceById(serviceId)
  if (!service) throw createError({ statusCode: 400, statusMessage: 'Invalid service.' })

  if (serviceId.startsWith('single_cage')) return { service, cageUnits: 1, turfUnits: 0 }
  if (serviceId === 'half_turf_60') return { service, cageUnits: 0, turfUnits: 1 }
  if (serviceId.startsWith('team_standard')) return { service, cageUnits: 2, turfUnits: 1 }
  return { service, cageUnits: CAGE_CAPACITY, turfUnits: TURF_CAPACITY }
}

export function blockCapacity(resourceId?: string | null) {
  try {
    return blockCapacityRaw(resourceId)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid resource.' })
  }
}

export function normalizeTime(value: string) {
  try {
    return normalizeTimeRaw(value)
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid time.' })
  }
}

/** Calendar-day arithmetic on a Central Time date string. */
export function addFacilityDays(date: string, days: number) {
  if (!DATE_PATTERN.test(date)) throw createError({ statusCode: 400, statusMessage: 'Invalid date.' })
  return addFacilityDaysRaw(date, days)
}

export function facilityWindow(date: string, time: string, durationMinutes: number) {
  if (!DATE_PATTERN.test(date)) throw createError({ statusCode: 400, statusMessage: 'Invalid date.' })
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 24 * 60) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid duration.' })
  }
  const normalizedTime = normalizeTime(time)
  const startAt = facilityInstant(date, normalizedTime)
  const endAt = new Date(startAt.getTime() + durationMinutes * 60_000)

  return { startAt, endAt, normalizedTime }
}

/**
 * Fetch only capacity data, once per calendar request. Overlap is half-open so
 * a reservation ending at 11 PM leaves the 11 PM slot free. Checkout still
 * checks capacity atomically via create_booking_hold.
 */
export async function loadDayCapacity(supabase: any, date: string) {
  const from = facilityInstant(date, String(OPENING_HOUR).padStart(2, '0') + ':00').toISOString()
  const to = facilityInstant(addFacilityDays(date, 1), '00:00').toISOString()
  const fields = 'start_at,end_at,cage_units,turf_units'
  const [bookings, blocks] = await Promise.all([
    supabase.from('bookings').select(fields + ',status,hold_expires_at', { count: 'exact' })
      .lt('start_at', to).gt('end_at', from).in('status', ['pending', 'confirmed']),
    supabase.from('blocked_times').select(fields, { count: 'exact' }).lt('start_at', to).gt('end_at', from),
  ])
  for (const result of [bookings, blocks]) {
    if (result.error || !result.data || result.count > result.data.length) throw new Error('Incomplete calendar data.')
  }
  const active = bookings.data.filter((b: any) => b.status === 'confirmed' || !b.hold_expires_at || Date.parse(b.hold_expires_at) > Date.now())
  const occupied = [...active, ...blocks.data].map(row => ({
    start: Date.parse(row.start_at), end: Date.parse(row.end_at),
    cages: Number(row.cage_units || 0), turf: Number(row.turf_units || 0),
  }))
  return (startAt: Date, endAt: Date, cageUnits: number, turfUnits: number) => {
    for (const row of occupied) {
      if (row.start < endAt.getTime() && row.end > startAt.getTime()) {
        cageUnits += row.cages
        turfUnits += row.turf
      }
    }
    return cageUnits <= CAGE_CAPACITY && turfUnits <= TURF_CAPACITY
  }
}

/** How far ahead customers (members or not) can book online. Team hour redemptions are exempt. */
export const BOOKING_HORIZON_DAYS = 7

/** Throws when a customer booking date is past the online booking horizon (facility dates). */
export function assertWithinBookingHorizon(date: string, now: Date = new Date()) {
  const lastDate = addFacilityDays(facilityDateParts(now).date, BOOKING_HORIZON_DAYS)
  if (date > lastDate) {
    throw createError({ statusCode: 400, statusMessage: `Online bookings open ${BOOKING_HORIZON_DAYS} days in advance. Please choose a date on or before ${lastDate}.` })
  }
}

export function bookingWindow(date: string, time: string, durationMinutes: number) {
  const window = facilityWindow(date, time, durationMinutes)
  const hour = Number(window.normalizedTime.split(':')[0])
  const minute = Number(window.normalizedTime.split(':')[1])

  if (window.startAt.getTime() <= Date.now() + 30 * 60_000) {
    throw createError({ statusCode: 400, statusMessage: 'Please choose a time at least 30 minutes from now.' })
  }
  if (hour < OPENING_HOUR || hour > LAST_START_HOUR || minute !== 0) {
    throw createError({ statusCode: 400, statusMessage: 'That time is outside online booking hours.' })
  }
  if (window.endAt > facilityInstant(addFacilityDays(date, 1), '00:00')) {
    throw createError({ statusCode: 400, statusMessage: 'Online sessions must end by midnight.' })
  }
  return window
}

export function facilityDateParts(value: string | Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: FACILITY_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value))
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` }
}

export function displayTime(time: string) {
  const [hourString, minute] = normalizeTime(time).split(':')
  const hour = Number(hourString)
  return `${hour % 12 || 12}:${minute} ${hour >= 12 ? 'PM' : 'AM'}`
}

/** Member rate for active members; cage-only team members (no turf benefits) pay full price off the cages. */
export function bookingPrice(service: ReturnType<typeof getServiceById>, membershipStatus?: string, includesTurf = true) {
  if (!service) throw createError({ statusCode: 400, statusMessage: 'Invalid service.' })
  const memberRate = membershipStatus === 'active' && (includesTurf || service.facilityType === 'cage')
  return memberRate ? service.memberPriceCents : service.priceCents
}
