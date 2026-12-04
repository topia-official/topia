import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addDays, buildDateValue, editDateValue, isCalendarDay, localToday, moveDateStart,
  readDateDraft, readDateValue, setDraftStartDay, shiftMonth
} from '../src/date-value.js'

afterEach(() => vi.useRealTimers())

describe('calendar grid civil days', () => {
  it('accepts exactly four-digit Gregorian days, including early years and leap centuries', () => {
    for (const day of ['0000-02-29', '0099-12-31', '2000-02-29', '2024-02-29', '9999-12-31']) {
      expect(isCalendarDay(day)).toBe(true)
      expect(addDays(day, 0)).toBe(day)
    }
    for (const day of ['1900-02-29', '2026-02-29', '2026-04-31', '2026-00-10', '2026-13-01',
      '2026-02-00', '2026-2-01', '026-01-01', '+02026-01-01', '2026-02-01T00:00Z', ' 2026-02-01']) {
      expect(isCalendarDay(day)).toBe(false)
      expect(() => addDays(day, 0)).toThrow(RangeError)
    }
  })

  it('steps by calendar days and clamps target months, including negative jumps', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
    expect(addDays('2026-11-02', -2)).toBe('2026-10-31')
    expect(addDays('0099-12-31', 1)).toBe('0100-01-01')
    expect(shiftMonth('2024-01-31', 1)).toBe('2024-02-29')
    expect(shiftMonth('2024-02-29', 12)).toBe('2025-02-28')
    expect(shiftMonth('2025-03-31', -1)).toBe('2025-02-28')
    expect(shiftMonth('2024-01-31', -13)).toBe('2022-12-31')
    expect(() => addDays('9999-12-31', 1)).toThrow(RangeError)
    expect(() => shiftMonth('2024-01-01', 0.1)).toThrow(RangeError)
  })

  it('uses the local calendar day at both ends of the day', () => {
    vi.useFakeTimers()
    for (const hour of [0, 23]) {
      vi.setSystemTime(new Date(2026, 0, 1, hour, 59))
      expect(localToday()).toBe('2026-01-01')
    }
  })
})

describe('editing date properties', () => {
  it('reads legacy strings, moves offset-bearing ranges without losing duration, and preserves metadata', () => {
    expect(readDateValue(null)).toEqual({ start: '' })
    expect(moveDateStart('2026-02-28T12:30:01.020+0800', '2026-03-01')).toEqual({
      start: '2026-03-01T12:30:01.020+0800'
    })
    const original = Object.freeze({
      start: '2026-03-07T23:30:02.003-05:00', end: '2026-03-09T00:45:06.070-04:00',
      time_zone: 'America/New_York', reminder: { offset: 15 }
    })
    const moved = moveDateStart(original, '2026-10-31')
    expect(moved).toEqual({ ...original, start: '2026-10-31T23:30:02.003-05:00', end: '2026-11-02T00:45:06.070-04:00' })
    expect(Date.parse(moved.end!) - Date.parse(moved.start)).toBe(Date.parse(original.end) - Date.parse(original.start))
    expect(original.start).toBe('2026-03-07T23:30:02.003-05:00')
  })

  it('changes only explicitly edited clock fields; supports removing a time or the whole end', () => {
    const original = { start: '2026-05-11T13:12:03.004+08:00', end: '2026-05-13T14:30Z', time_zone: 'Asia/Shanghai' }
    expect(editDateValue(original, { startTime: '15:01' }).start).toBe('2026-05-11T15:01:03.004+08:00')
    expect(editDateValue(original, { startTime: '15:01:32' }).start).toBe('2026-05-11T15:01:32+08:00')
    expect(editDateValue(original, { startTime: '15:01:32.0005-03:30' }).start).toBe('2026-05-11T15:01:32.0005-03:30')
    expect(editDateValue(original, { startDay: '2026-05-12', endDay: '2026-05-17' }).end).toBe('2026-05-17T14:30Z')
    expect(editDateValue(original, { startTime: null, endTime: null })).toEqual({
      start: '2026-05-11', end: '2026-05-13', time_zone: 'Asia/Shanghai'
    })
    expect(editDateValue(original, { endDay: null })).toEqual({ start: original.start, time_zone: original.time_zone })
  })

  it('rejects nonexistent dates, invalid clocks/offsets and reversed ranges down to fractional seconds', () => {
    for (const startTime of ['', '9:00', '24:00', '12:60', '13:01:60', '13:01:02.', '12:30+24:00', '12:30-01:60']) {
      expect(() => editDateValue('2026-01-02', { startTime })).toThrow(RangeError)
    }
    expect(editDateValue('2026-01-02T99:99', { startTime: '14:30' })).toEqual({ start: '2026-01-02T14:30' })
    expect(() => editDateValue({ start: '2026-03-08T02:30', time_zone: 'America/New_York' }, {})).toThrow(RangeError)
    expect(() => editDateValue('2026-02-30', {})).toThrow(RangeError)
    expect(() => editDateValue('2026-02-28', { endDay: '2026-02-30' })).toThrow(RangeError)
    expect(() => editDateValue('2026-01-02', { endTime: '12:00' })).toThrow(RangeError)
    expect(() => editDateValue('2026-01-02', { endDay: '2026-01-01' })).toThrow(RangeError)
    expect(() => editDateValue({ start: '2026-10-31T12:00:00.0002Z', end: '2026-10-31T14:00:00.0001+02:00' }, {})).toThrow(RangeError)
    expect(() => editDateValue({ start: '2026-10-31T12:00:00.1Z', end: '2026-10-31T14:00:00.100+02:00' }, {})).not.toThrow()
    expect(() => editDateValue({ start: '2026-10-31T23:00-04:00', end: '2026-11-01T01:00Z' }, {})).toThrow(RangeError)
  })

  it('compares mixed floating and offset endpoints in the stored zone, including DST gaps and folds', () => {
    const sh = { start: '2026-01-02T10:00', end: '2026-01-02T02:30Z', time_zone: 'Asia/Shanghai' }
    expect(editDateValue(sh, {})).toEqual(sh)
    expect(() => editDateValue(sh, { endTime: '01:59Z' })).toThrow(RangeError)
    const ny = { start: '2026-11-01T01:50-04:00', end: '2026-11-01T01:10', time_zone: 'America/New_York' }
    expect(editDateValue(ny, {})).toEqual(ny)
    expect(() => editDateValue({ ...ny, start: '2026-03-08T00:00-05:00', end: '2026-03-08T02:15' }, {})).toThrow(RangeError)
  })

  it('round trips mixed date-only/timed drafts without adding time to the date-only endpoint', () => {
    for (const raw of [
      { start: '2026-01-02', end: '2026-01-03T00:22:33.444Z' },
      { start: '2026-01-02T12:13:14+08:00', end: '2026-01-03' }
    ]) expect(buildDateValue(raw, readDateDraft(raw))).toEqual(raw)
    const raw = { start: '2026-10-31T09:10:11.12Z', end: '2026-11-02T10:11:12.2Z', customFlag: true }
    const draft = setDraftStartDay(readDateDraft(raw), '2026-11-30')
    expect(draft.endDay).toBe('2026-12-02')
    expect(buildDateValue(raw, draft)).toEqual(moveDateStart(raw, draft.startDay))
    expect(buildDateValue(raw, { ...draft, includeTime: false, hasEnd: false })).toEqual({ start: draft.startDay, customFlag: true })
    const incomplete = setDraftStartDay(draft, '2026-11-')
    expect(incomplete.startDay).toBe('2026-11-')
    expect(() => buildDateValue(raw, incomplete)).toThrow(RangeError)
  })
})
