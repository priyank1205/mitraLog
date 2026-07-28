import { describe, expect, it } from 'vitest'
import { comingSaturdayEvening, formatWhen, formatWhenShort, isLocalDateTime, parseLocalDateTime, toLocalDateTime } from './when'

// Local wall clock throughout, so these are built with the local constructor
// rather than parsed from a Z string. A test written the other way would pass in
// London and fail in Bengaluru.
const local = (year: number, month: number, day: number, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute)

describe('comingSaturdayEvening', () => {
  it('finds the coming Saturday from any day of the week', () => {
    // Wednesday 29 July 2026 through Friday 31 July all point at 1 August.
    expect(comingSaturdayEvening(local(2026, 7, 28, 10, 0))).toBe('2026-08-01T19:00')
    expect(comingSaturdayEvening(local(2026, 7, 29, 23, 59))).toBe('2026-08-01T19:00')
    expect(comingSaturdayEvening(local(2026, 7, 31, 6, 0))).toBe('2026-08-01T19:00')
    // Sunday is the far side of it, so it waits nearly a week.
    expect(comingSaturdayEvening(local(2026, 8, 2, 9, 0))).toBe('2026-08-08T19:00')
  })

  it('offers tonight on a Saturday afternoon and next week once seven has passed', () => {
    expect(comingSaturdayEvening(local(2026, 8, 1, 15, 0))).toBe('2026-08-01T19:00')
    expect(comingSaturdayEvening(local(2026, 8, 1, 19, 0))).toBe('2026-08-08T19:00')
    expect(comingSaturdayEvening(local(2026, 8, 1, 22, 30))).toBe('2026-08-08T19:00')
  })

  it('crosses a month and a year without arithmetic of its own', () => {
    expect(comingSaturdayEvening(local(2026, 12, 30, 8, 0))).toBe('2027-01-02T19:00')
  })

  it('always returns a value the input and the parser both accept', () => {
    for (let day = 1; day <= 31; day += 1) {
      expect(isLocalDateTime(comingSaturdayEvening(local(2026, 3, day, 12, 0)))).toBe(true)
    }
  })
})

describe('parseLocalDateTime', () => {
  it('reads what the input writes', () => {
    expect(parseLocalDateTime('2026-08-01T19:00')).toEqual(local(2026, 8, 1, 19, 0))
    // Some browsers append seconds. The value still has to survive a reload.
    expect(parseLocalDateTime('2026-08-01T19:00:00')).toEqual(local(2026, 8, 1, 19, 0))
  })

  it('rejects a date that does not exist rather than rolling it forward', () => {
    // new Date(2026, 1, 31) is 3 March, which would have been accepted silently.
    expect(parseLocalDateTime('2026-02-31T19:00')).toBeNull()
    expect(parseLocalDateTime('2026-08-01T25:00')).toBeNull()
    expect(parseLocalDateTime('2026-13-01T19:00')).toBeNull()
    expect(parseLocalDateTime('2026-00-10T19:00')).toBeNull()
  })

  it('rejects anything that is not the wall clock format', () => {
    // The hash is untrusted input, and these are the shapes it arrives in.
    for (const value of ['', '   ', 'Saturday', '2026-08-01', '2026-08-01T19', '01/08/2026 19:00', '2026-08-01T19:00Z', '<img onerror=alert(1)>']) {
      expect(parseLocalDateTime(value), value).toBeNull()
    }
  })

  it('round trips through the formatter', () => {
    const value = '2027-01-02T07:05'
    expect(toLocalDateTime(parseLocalDateTime(value)!)).toBe(value)
  })
})

describe('formatWhen', () => {
  it('says the day, the date and the hour', () => {
    expect(formatWhen('2026-08-01T19:00')).toBe('Saturday 1 August at 7:00 pm')
    expect(formatWhen('2026-12-25T09:30')).toBe('Friday 25 December at 9:30 am')
  })

  it('gets midnight and noon right', () => {
    expect(formatWhen('2026-08-01T00:00')).toBe('Saturday 1 August at 12:00 am')
    expect(formatWhen('2026-08-01T12:00')).toBe('Saturday 1 August at 12:00 pm')
  })

  // The share message drops the whole clause rather than printing a broken one.
  it('gives back nothing for a time it cannot read', () => {
    expect(formatWhen('2026-02-31T19:00')).toBe('')
  })
})

describe('formatWhenShort', () => {
  it('abbreviates for the one line it has over the map', () => {
    expect(formatWhenShort('2026-08-01T19:00')).toBe('Sat 1 Aug, 7:00 pm')
  })

  // This one is a label on a control, so it has to say something.
  it('states that there is no time rather than going blank', () => {
    expect(formatWhenShort('nonsense')).toBe('No time set')
  })
})
