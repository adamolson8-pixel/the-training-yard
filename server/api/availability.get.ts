import { serverSupabaseServiceRole } from '#supabase/server'
import { assertWithinBookingHorizon, bookingWindow, displayTime, serviceCapacity, OPENING_HOUR, LAST_START_HOUR, loadDayCapacity } from '../utils/booking'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const date = String(query.date || '')
  const serviceId = String(query.service_id || query.resource_id || '')
  if (!date || !serviceId) throw createError({ statusCode: 400, statusMessage: 'Date and service are required.' })

  const { service, cageUnits, turfUnits } = serviceCapacity(serviceId)
  const supabase = serverSupabaseServiceRole(event)
  const slots = []

  try {
    let hasCapacity: Awaited<ReturnType<typeof loadDayCapacity>> | undefined
    for (let hour = OPENING_HOUR; hour <= LAST_START_HOUR; hour++) {
      const time = `${String(hour).padStart(2, '0')}:00`
      let window
      try {
        window = bookingWindow(date, time, service.durationMinutes)
        if (!service.isTeam) assertWithinBookingHorizon(date)
      } catch {
        slots.push({ time: displayTime(time), raw_time: `${date}T${time}:00`, available: false })
        continue
      }

      hasCapacity ??= await loadDayCapacity(supabase, date)
      slots.push({
        time: displayTime(time),
        raw_time: `${date}T${time}:00`,
        available: hasCapacity(window.startAt, window.endAt, cageUnits, turfUnits),
      })
    }
    setHeader(event, 'Cache-Control', 'no-store')
    return { slots }
  } catch (error) {
    console.error('[availability] Failed closed:', error)
    throw createError({ statusCode: 503, statusMessage: 'Live availability is temporarily unavailable. Please try again.' })
  }
})
