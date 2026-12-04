import { describe, expect, it } from 'vitest'
import type { BlockRecord } from '@topia/core/shared'
import { calendarColumnAt, layoutCalendarMonth, layoutCalendarWeek, moveCalendarRecord, resizeCalendarRecord } from '../src/views/calendar-layout.js'

function row(id: string, value: BlockRecord['properties'][string]): BlockRecord {
  return {
    id, type: 'page', parent_table: 'collection', parent_id: 'collection', properties: { due: value },
    content: [], format: {}, alive: true, version: 1, created_time: 0, last_edited_time: 0
  }
}

function segments(rows: BlockRecord[]) {
  return layoutCalendarMonth(2025, 0, rows, 'due').flatMap(week =>
    week.days.flatMap(day => day.segments.map(segment => ({
      id: segment.row.id, from: day.date, to: segment.endDate, span: segment.span, lane: segment.lane,
      before: segment.continuesBefore, after: segment.continuesAfter
    }))))
}

describe('calendar week layout', () => {
  it('clips inclusive ranges at grid and week boundaries, including adjacent-month cells', () => {
    const parts = segments([row('span', { start: '2024-12-12', end: '2025-01-07' })])
    expect(parts).toEqual([
      { id: 'span', from: '2024-12-29', to: '2025-01-04', span: 7, lane: 0, before: true, after: true },
      { id: 'span', from: '2025-01-05', to: '2025-01-07', span: 3, lane: 0, before: true, after: false }
    ])
    const last = segments([row('tail', { start: '2025-02-01', end: '2025-03-15' })])
    expect(last).toMatchObject([{from:'2025-02-01', to:'2025-02-01', span:1, before:false, after:true}])
  })

  it('keeps overlapping records in view order and reuses space on disjoint days', () => {
    const rows = [
      row('first', '2025-01-07'), row('second', { start: '2025-01-06', end: '2025-01-08' }),
      row('third', { start: '2025-01-08', end: '2025-01-10' }), row('weekend', '2025-01-11')
    ]
    const week = layoutCalendarMonth(2025, 0, rows, 'due')[1]
    expect(week.laneCount).toBe(3)
    expect(segments(rows).map(part => [part.id, part.lane])).toEqual([
      ['second', 1], ['first', 0], ['third', 2], ['weekend', 0]
    ])
    const reversed = segments([...rows].reverse())
    expect(reversed.find(part => part.id === 'first')?.lane).toBe(2)
  })

  it('renders one chip for same-day, missing or reversed ends, and skips invalid starts', () => {
    const parts = segments([
      row('legacy', '2025-01-31T20:45:00-08:00'),
      row('same', { start: '2025-01-31', end: '2025-01-31' }),
      row('backwards', { start: '2025-01-31', end: '2025-01-29' }),
      row('empty', ''), row('impossible', '2024-12-32'), row('outside', '2025-02-02')
    ])
    expect(parts.map(p => [p.id, p.from, p.span])).toEqual(
      ['legacy','same','backwards'].map(id => [id,'2025-01-31',1]))
  })

  it('builds whole weeks for four- and six-week months and uses the requested property', () => {
    const entry = row('a', '2026-02-12')
    entry.properties.other = { start: '2026-02-14' }
    const february = layoutCalendarMonth(2026, 1, [entry], 'other')
    expect(february).toHaveLength(4)
    expect(february[1].days[6].segments[0].row.id).toBe('a')
    expect(layoutCalendarMonth(2025, 2, [entry])).toHaveLength(6)
    expect(layoutCalendarMonth(2026, 1, [entry]).every(week => week.laneCount === 0)).toBe(true)
  })
})

describe('calendar drag anchors', () => {
  it('hit tests the pointer against the actual width of seven columns', () => {
    const rect = {left: 24, width: 714}
    expect([1,24,125,126,400,737,900].map(x => calendarColumnAt(x,rect))).toEqual([0,0,0,1,3,6,6])
  })
  it.each([
    ['2025-03-08T25:61', '2025-03-08', '2025-03-09'],
    [{start:'2025-03-11', end:'2025-03-08'}, '2025-03-11', '2025-03-12'],
    [{start:'9999-12-29', end:'9999-12-31'}, '9999-12-29', '9999-12-30'],
    ['0000-01-01', '0000-01-02', '0000-01-01'],
    ['2025-02-29', '2025-02-28', '2025-03-01'],
    ['2025-03-08', '2025-03-08', '2025-03-09oops']
  ] as const)('drops invalid dates or ranges without writing: %j', (value, from, to) => {
    expect(moveCalendarRecord(value, from, to)).toBeUndefined()
  })

  it('moves from a continuation in civil days and preserves both time suffixes and metadata', () => {
    const range = { start:'2025-03-07T23:45:00-08:00', end:'2025-03-11T02:30:00-07:00',
      time_zone:'America/Los_Angeles', reminder:'at_start' }
    expect(moveCalendarRecord(range,'2025-03-10','2025-03-12')).toEqual({
      ...range, start:'2025-03-09T23:45:00-08:00', end:'2025-03-13T02:30:00-07:00'
    })
    expect(moveCalendarRecord(range,'2025-03-10','2025-03-10')).toBeUndefined()
    expect(moveCalendarRecord('2024-03-01','2024-03-01','2024-02-29')).toEqual({start:'2024-02-29'})
  })
})

describe('Calendar week and resize', () => {
  it('lays out a Monday-start week across a month and year boundary', () => {
    const weeks = layoutCalendarWeek('2027-01-01', [
      row('a', { start: '2026-12-26', end: '2027-01-02' }),
      row('b', { start: '2026-12-30', end: '2027-01-09' })
    ], 'due', 1)
    expect(weeks).toHaveLength(1)
    expect(weeks[0].days.map(cell => cell.date)).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'
    ])
    expect(weeks[0].days[0].segments[0]).toMatchObject({ span: 6, continuesBefore: true, continuesAfter: false })
    expect(weeks[0].days[2].segments[0]).toMatchObject({ span: 5, lane: 1, continuesBefore: false, continuesAfter: true })
    expect(layoutCalendarMonth(2027, 0, [], 'due', 1)[0].days[0].date).toBe('2026-12-28')
    expect(layoutCalendarMonth(2027, 0, [], 'due', 0)[0].days[0].date).toBe('2026-12-27')
  })

  it('stretches either edge of a single date and retains timed endpoints and metadata', () => {
    const single = { start: '2026-11-30T09:00:12+08:00', time_zone: 'Asia/Shanghai', original_label: 'Imported' }
    expect(resizeCalendarRecord(single, 'start', '2026-11-28')).toEqual({
      ...single, start: '2026-11-28T09:00:12+08:00', end: single.start
    })
    expect(resizeCalendarRecord(single, 'end', '2026-12-03')).toEqual({
      ...single, end: '2026-12-03T09:00:12+08:00'
    })
    expect(resizeCalendarRecord(single, 'start', '2026-12-03')).toBeUndefined()
    expect(resizeCalendarRecord(single, 'end', '2026-11-30')).toBeUndefined()
  })

  it('clamps an overnight range at its fixed endpoint when the old clocks cross', () => {
    const overnight = { start: '2026-11-30T19:00:00+08:00', end: '2026-12-01T09:00:00+08:00', time_zone: 'Asia/Shanghai' }
    expect(resizeCalendarRecord(overnight, 'end', '2026-11-29')).toEqual({ ...overnight, end: overnight.start })
    expect(resizeCalendarRecord(overnight, 'start', '2026-12-02')).toEqual({ ...overnight, start: overnight.end })
    expect(resizeCalendarRecord(overnight, 'end', '2026-11-31')).toBeUndefined()
  })
})
