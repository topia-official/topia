import { describe, expect, it } from 'vitest'
import { lastDueTemplateDay, nextTemplateDay, readTemplateRepeat } from './database-template-repeat.js'

const schedule = { frequency: 'day', interval: 1, startDay: '2026-01-31', time: '09:00', timeZone: 'Asia/Shanghai' } as const

describe('repeating database template dates', () => {
  it('uses the saved time zone and treats skipped DST times as due once that wall time has passed', () => {
    expect(lastDueTemplateDay(schedule, new Date('2026-03-01T00:59:59Z'))).toBe('2026-02-28')
    expect(lastDueTemplateDay(schedule, new Date('2026-03-01T01:00:00Z'))).toBe('2026-03-01')
    const spring = { ...schedule, time: '02:30', timeZone: 'America/New_York' }
    expect(lastDueTemplateDay(spring, new Date('2026-03-08T06:59:59Z'))).toBe('2026-03-07')
    expect(lastDueTemplateDay(spring, new Date('2026-03-08T07:00:00Z'))).toBe('2026-03-08')
  })

  it('keeps calendar anchors when stepping across short months, leap years and weekly intervals', () => {
    const monthly = { ...schedule, frequency: 'month' } as const
    expect(nextTemplateDay(monthly, '2026-01-31')).toBe('2026-02-28')
    expect(nextTemplateDay(monthly, '2026-02-28')).toBe('2026-03-31')
    const yearly = { ...schedule, frequency: 'year', startDay: '2024-02-29' } as const
    expect(nextTemplateDay(yearly, '2027-02-28')).toBe('2028-02-29')
    expect(nextTemplateDay({ ...schedule, frequency: 'week', interval: 2 }, '2026-02-01')).toBe('2026-02-14')
  })

  it('rejects malformed schedules', () => {
    expect(readTemplateRepeat(schedule)).toEqual(schedule)
    expect(readTemplateRepeat({ ...schedule, time: '24:00' })).toBeUndefined()
    expect(readTemplateRepeat({ ...schedule, timeZone: 'Not/AZone' })).toBeUndefined()
    expect(readTemplateRepeat({ ...schedule, interval: 0 })).toBeUndefined()
    expect(readTemplateRepeat({ ...schedule, startDay: '2026-02-29' })).toBeUndefined()
  })
})
