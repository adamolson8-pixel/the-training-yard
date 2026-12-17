import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { FACILITY_START_HOURS, facilityInstant, OPENING_TIME, CLOSING_TIME, PUBLIC_HOURS } from '../lib/facilityTime.mjs'

const jiti = createJiti(import.meta.url)
const { bookingWindow, loadDayCapacity } = jiti('../server/utils/booking.ts')
const { teamBookingWindow } = jiti('../server/utils/teamBooking.ts')
const { ALL_SLOTS } = jiti('../app/utils/timeSlots.ts')
globalThis.createError = options => new Error(options.statusMessage)

test('twenty daily starts, Central time, including daylight saving transition days', () => {
  assert.equal(OPENING_TIME, '04:00')
  assert.equal(CLOSING_TIME, '00:00')
  assert.equal(PUBLIC_HOURS, 'Open daily from 4 a.m. to midnight')
  assert.equal(FACILITY_START_HOURS.length, 20)
  assert.equal(ALL_SLOTS.length, 20)
  assert.equal(ALL_SLOTS[0], '4:00 AM')
  assert.equal(ALL_SLOTS.at(-1), '11:00 PM')
  const now = Date.now
  try {
    for (const date of ['2027-03-14', '2027-07-01', '2027-11-07', '2027-12-31']) {
      const midnight = facilityInstant(date, '00:00')
      Date.now = () => +midnight
      for (const time of ['04:00', '11:00 PM']) {
        bookingWindow(date, time, 60)
        teamBookingWindow(date, time, 1, midnight)
      }
      for (const time of ['03:00', '04:30', '00:00']) {
        assert.throws(() => bookingWindow(date, time, 60))
        assert.throws(() => teamBookingWindow(date, time, 1, midnight))
      }
      bookingWindow(date, '22:00', 120)
      teamBookingWindow(date, '21:00', 3, midnight)
      assert.throws(() => bookingWindow(date, '23:00', 90))
      assert.throws(() => teamBookingWindow(date, '22:00', 3, midnight))
    }
  } finally { Date.now = now }
})

test('blocks, expired holds and adjacent reservations use the same overlap rules at the new boundaries', async () => {
  const date = '2027-07-01'
  const time = hh => facilityInstant(date, hh + ':00')
  const window = (start, end) => ({ start_at: time(start).toISOString(), end_at: time(end).toISOString() })
  const db = {
    bookings: [
      { ...window('04', '05'), status: 'confirmed', cage_units: 4 },
      { ...window('05', '06'), status: 'pending', cage_units: 4, hold_expires_at: '2000-01-01' },
    ],
    blocked_times: [{ ...window('21', '23'), turf_units: 1 }],
    from(table) {
      return { data: this[table], count: this[table].length, select() { return this }, gt() { return this }, lt() { return this }, in() { return this } }
    },
  }
  const free = await loadDayCapacity(db, date)
  assert.equal(free(time('04'), time('05'), 1, 0), false)
  assert.equal(free(time('05'), time('06'), 1, 0), true)
  assert.equal(free(time('20'), time('22'), 0, 1), false)
  assert.equal(free(time('23'), facilityInstant('2027-07-02', '00:00'), 0, 1), true)
})
