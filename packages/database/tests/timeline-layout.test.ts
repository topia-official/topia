import { describe, expect, it } from 'vitest'
import { TIMELINE_SCALES } from '@topia/core/shared'
import { clipTimelineBar, getTimelineRange, stepTimeline, timelineDate, timelineDay } from '../src/views/timeline-layout.js'

describe('Timeline scale and projection', () => {
  it('uses real calendar periods instead of compressed day labels', () => {
    const anchor = '2028-02-29'
    const day = getTimelineRange(anchor, 'day')
    expect(timelineDate(day.start)).toBe('2028-02-24')
    expect(day.dayWidth).toBe(36)
    expect(day.ticks).toHaveLength(28)
    const week = getTimelineRange(anchor, 'week')
    expect(timelineDate(week.start)).toBe('2028-02-21')
    expect(week.ticks.every(tick => tick.end - tick.day === 7)).toBe(true)
    expect(getTimelineRange(anchor, 'biweek').ticks.every(tick => tick.end - tick.day === 14)).toBe(true)
    const month = getTimelineRange(anchor, 'month')
    expect(month.ticks.slice(0, 3).map(tick => tick.end - tick.day)).toEqual([31, 29, 31])
    const quarter = getTimelineRange(anchor, 'quarter')
    expect(quarter.ticks.slice(0, 2).map(tick => tick.label)).toEqual(['Q4 2027', 'Q1 2028'])
    const year = getTimelineRange(anchor, 'year')
    expect(year.ticks.slice(0, 3).map(tick => tick.end - tick.day)).toEqual([365, 366, 365])
    expect(stepTimeline(anchor, 'week', 1)).toBe('2028-03-28')
    expect(stepTimeline(anchor, 'year', 1)).toBe('2029-02-28')
  })

  it('clips outlying and very short bars to the scrollable date range', () => {
    const range = { start: 20, end: 30, dayWidth: 36 }
    expect(clipTimelineBar(1, 19, range)).toBeUndefined()
    expect(clipTimelineBar(30, 50, range)).toBeUndefined()
    expect(clipTimelineBar(17, 34, range)).toMatchObject({ left: 0, clippedStart: true, clippedEnd: true })
    const short = clipTimelineBar(29, 29, { ...range, dayWidth: 1.1 })!
    expect(short.left + short.width).toBeCloseTo(11)
  })

  it('retains valid visible dates at the supported year limits', () => {
    for (const scale of TIMELINE_SCALES) {
      const early = getTimelineRange('0000-01-01', scale)
      const late = getTimelineRange('9999-12-31', scale)
      expect(timelineDate(early.start)).toBe('0000-01-01')
      expect(timelineDate(late.end - 1)).toBe('9999-12-31')
      expect(late.start).toBeLessThan(timelineDay('9999-12-31')!)
      expect(late.ticks.every(tick => tick.day < tick.end)).toBe(true)
    }
  })
})
