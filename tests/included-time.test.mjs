import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url)
globalThis.createError = options => new Error(options.statusMessage)
const { memberCoverage, facilityWeek } = jiti('../server/utils/includedTime.ts')
const { serviceCapacity } = jiti('../server/utils/booking.ts')

const NOW = new Date('2026-12-22T18:00:00Z') // Tuesday noon, Central
const USER = 'member-1'
const service = id => serviceCapacity(id).service

/** Applies the same filters the real query would, over an in-memory list of bookings. */
function fakeSupabase(rows) {
  return { from: () => {
    let list = rows
    const query = {
      select: () => query,
      eq: (c, v) => { list = list.filter(r => r[c] === v); return query },
      gt: (c, v) => { list = list.filter(r => r[c] > v); return query },
      gte: (c, v) => { list = list.filter(r => r[c] >= v); return query },
      lte: (c, v) => { list = list.filter(r => r[c] <= v); return query },
      in: (c, v) => { list = list.filter(r => v.includes(r[c])); return query },
      then: (resolve, reject) => Promise.resolve({ data: list, error: null }).then(resolve, reject),
    }
    return query
  } }
}
const booked = (kind, date, minutes = 60, extra = {}) => ({
  user_id: USER, booking_date: date, included_minutes: minutes, status: 'confirmed', hold_expires_at: null,
  start_at: `${date}T23:00:00.000Z`, cage_units: kind === 'cage' ? 1 : 0, turf_units: kind === 'turf' ? 1 : 0, ...extra,
})
const cover = (type, serviceId, date, rows = [], { status = 'active', includesTurf = true, userId = USER, turfDaily = false } = {}) =>
  memberCoverage(fakeSupabase(rows), userId, { membership_type: type, membership_status: status, turf_included_daily: turfDaily }, service(serviceId), date, includesTurf, NOW)

test('weeks run Monday through Sunday, across year end', () => {
  assert.deepEqual(facilityWeek('2026-12-21'), { monday: '2026-12-21', sunday: '2026-12-27' })
  assert.deepEqual(facilityWeek('2026-12-27'), { monday: '2026-12-21', sunday: '2026-12-27' })
  assert.deepEqual(facilityWeek('2027-01-01'), { monday: '2026-12-28', sunday: '2027-01-03' })
})

for (const type of ['individual', 'family']) {
  test(`${type}: one free turf hour a week, then the member rate`, async () => {
    const first = await cover(type, 'half_turf_60', '2026-12-22')
    assert.equal(first.amountCents, 0)
    assert.equal(first.includedMinutes, 60)
    assert.equal(first.period, 'week')

    const used = [booked('turf', '2026-12-22')]
    const sameWeek = await cover(type, 'half_turf_60', '2026-12-27', used)
    assert.equal(sameWeek.amountCents, 5625)
    assert.equal(sameWeek.allowanceUsed, true)
    assert.equal((await cover(type, 'half_turf_60', '2026-12-28', used)).amountCents, 0)
  })

  test(`${type}: turf and cage time don't use each other up`, async () => {
    assert.equal((await cover(type, 'single_cage_60', '2026-12-22', [booked('turf', '2026-12-22')])).amountCents, 0)
    assert.equal((await cover(type, 'half_turf_60', '2026-12-22', [booked('cage', '2026-12-22')])).amountCents, 0)
  })
}

test('individual: one free cage hour a day', async () => {
  const day = '2026-12-22'
  assert.equal((await cover('individual', 'single_cage_60', day)).amountCents, 0)
  assert.equal((await cover('individual', 'single_cage_60', day, [booked('cage', day)])).amountCents, 3750)
  assert.equal((await cover('individual', 'single_cage_60', '2026-12-23', [booked('cage', day)])).amountCents, 0)
  const half = await cover('individual', 'single_cage_60', day, [booked('cage', day, 30)])
  assert.equal(half.includedMinutes, 30)
  assert.equal(half.amountCents, 2250)
})

test('family: two free cage hours a day, then the member rate', async () => {
  const day = '2026-12-22'
  assert.equal((await cover('family', 'single_cage_60', day, [booked('cage', day)])).amountCents, 0)
  const third = await cover('family', 'single_cage_60', day, [booked('cage', day), booked('cage', day)])
  assert.equal(third.amountCents, 3750)
  assert.equal(third.allowanceUsed, true)
})

test('upcoming included cage bookings: 3 for individual, 6 for family; turf not counted', async () => {
  const days = ['2026-12-23', '2026-12-24', '2026-12-25']
  const three = days.map(d => booked('cage', d))
  const individual = await cover('individual', 'single_cage_60', '2026-12-26', three)
  assert.equal(individual.limitReached, true)
  assert.equal(individual.amountCents, 3750)
  assert.equal((await cover('family', 'single_cage_60', '2026-12-26', three)).amountCents, 0)
  assert.equal((await cover('family', 'single_cage_60', '2026-12-26', [...three, ...three])).limitReached, true)
  assert.equal((await cover('individual', 'half_turf_60', '2026-12-26', three)).amountCents, 0)
  assert.equal((await cover('individual', 'single_cage_60', '2026-12-26', [three[0], three[1], booked('turf', '2026-12-23')])).amountCents, 0)
})

test('cancelled bookings and expired holds give the time back; live holds count', async () => {
  const day = '2026-12-22'
  for (const extra of [{ status: 'cancelled' }, { status: 'expired' }, { status: 'pending', hold_expires_at: '2026-12-22T17:00:00Z' }]) {
    assert.equal((await cover('individual', 'half_turf_60', day, [booked('turf', day, 60, extra)])).amountCents, 0)
  }
  const held = booked('turf', day, 60, { status: 'pending', hold_expires_at: '2026-12-22T18:20:00Z' })
  assert.equal((await cover('individual', 'half_turf_60', day, [held])).amountCents, 5625)
})

test('cage-only team members, inactive members and guests get no free turf', async () => {
  const day = '2026-12-22'
  assert.equal((await cover('individual', 'half_turf_60', day, [], { includesTurf: false })).amountCents, 7500)
  assert.equal((await cover('individual', 'single_cage_60', day, [], { includesTurf: false })).amountCents, 0)
  for (const status of ['none', 'past_due', 'canceled']) {
    assert.equal((await cover('family', 'half_turf_60', day, [], { status })).amountCents, 7500)
    assert.equal((await cover('family', 'single_cage_60', day, [], { status })).amountCents, 5000)
  }
  const guest = await memberCoverage(fakeSupabase([]), null, null, service('half_turf_60'), day)
  assert.equal(guest.amountCents, 7500)
  assert.equal(guest.includedMinutes, 0)
})

test('daily turf exception: one free turf hour a day, for that member only', async () => {
  const used = [booked('turf', '2026-12-22')]
  const daily = { turfDaily: true }
  const nextDay = await cover('family', 'half_turf_60', '2026-12-23', used, daily)
  assert.equal(nextDay.amountCents, 0)
  assert.equal(nextDay.period, 'day')
  const second = await cover('family', 'half_turf_60', '2026-12-22', used, daily)
  assert.equal(second.amountCents, 5625)
  assert.equal(second.allowanceUsed, true)
  // Cage time is unchanged, and other members stay weekly
  assert.equal((await cover('family', 'single_cage_60', '2026-12-22', used, daily)).amountCents, 0)
  assert.equal((await cover('family', 'half_turf_60', '2026-12-23', used)).amountCents, 5625)
  // Only while the membership is active and includes turf
  assert.equal((await cover('family', 'half_turf_60', '2026-12-23', [], { ...daily, status: 'canceled' })).amountCents, 7500)
  assert.equal((await cover('family', 'half_turf_60', '2026-12-23', [], { ...daily, includesTurf: false })).amountCents, 7500)
})
