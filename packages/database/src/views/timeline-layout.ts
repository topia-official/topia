import type { TimelineScale } from '@topia/core/shared'
import { addDays, isCalendarDay, shiftMonth } from '../date-value.js'

const DAY_MS = 86_400_000
export const TIMELINE_FIRST_DAY = Date.parse('0000-01-01') / DAY_MS
export const TIMELINE_LAST_DAY = Date.parse('9999-12-31') / DAY_MS
const monthName = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' })
const weekName = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })

const scales = {
  day: { width: 36, columns: 28, days: 1, step: 7 },
  week: { width: 14, columns: 12, days: 7, step: 28 },
  biweek: { width: 7, columns: 12, days: 14, step: 56 },
  month: { width: 5, columns: 7, months: 1, step: 3 },
  quarter: { width: 2.4, columns: 6, months: 3, step: 6 },
  year: { width: 1.1, columns: 4, months: 12, step: 12 }
} as const

export function timelineDay(value: unknown): number | undefined {
  if (typeof value !== 'string') return
  const day = value.slice(0, 10)
  if (isCalendarDay(day)) return Date.parse(day) / DAY_MS
}

export function timelineDate(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

function monthAt(day: number, step: number): number {
  const date = new Date(day * DAY_MS)
  date.setUTCMonth(date.getUTCMonth() + step, 1)
  return date.getTime() / DAY_MS
}

function alignedStart(anchor: string, scale: TimelineScale): number {
  const day = timelineDay(anchor)!
  if (scale === 'day') return day - 5
  if (scale === 'week' || scale === 'biweek') {
    const weekday = new Date(anchor).getUTCDay()
    return day - (weekday + 6) % 7 - (scale === 'week' ? 7 : 14)
  }
  const month = Number(anchor.slice(5, 7))
  if (scale === 'month') return monthAt(day, -1)
  if (scale === 'quarter') return monthAt(day, -((month - 1) % 3) - 3)
  return monthAt(day, 1 - month - 12)
}

function tickLabel(date: Date, scale: TimelineScale): string {
  if (scale === 'day') return String(date.getUTCDate())
  if (scale === 'week' || scale === 'biweek') return weekName.format(date)
  if (scale === 'month') return monthName.format(date) + (date.getUTCMonth() === 0 ? ' ' + date.getUTCFullYear() : '')
  if (scale === 'quarter') return 'Q' + (Math.floor(date.getUTCMonth() / 3) + 1) + ' ' + date.getUTCFullYear()
  return String(date.getUTCFullYear())
}

export function getTimelineRange(anchor: string, scale: TimelineScale) {
  const config = scales[scale]
  const first = alignedStart(anchor, scale)
  const dayAt = (index: number) => 'days' in config ? first + index * config.days : monthAt(first, index * config.months)
  const boundaries = [...new Set(Array.from({ length: config.columns + 1 }, (_, index) =>
    Math.min(TIMELINE_LAST_DAY + 1, Math.max(TIMELINE_FIRST_DAY, dayAt(index)))))]
  const start = boundaries[0]
  const end = boundaries.at(-1)!
  const ticks = boundaries.slice(0, -1).map((day, index) => {
    const date = new Date(day * DAY_MS)
    return {
      day, end: boundaries[index + 1],
      label: tickLabel(date, scale),
      month: scale === 'day' && date.getUTCDate() === 1 ? monthName.format(date) : undefined,
      weekend: scale === 'day' && (date.getUTCDay() === 0 || date.getUTCDay() === 6)
    }
  })
  return { start, end, ticks, dayWidth: config.width }
}

export function stepTimeline(anchor: string, scale: TimelineScale, direction: -1 | 1): string {
  const config = scales[scale]
  return 'days' in config ? addDays(anchor, direction * config.step) : shiftMonth(anchor, direction * config.step)
}

export function clipTimelineBar(start: number, end: number, range: { start: number; end: number; dayWidth: number }) {
  if (end < range.start || start >= range.end) return
  const left = (Math.max(start, range.start) - range.start) * range.dayWidth
  const span = (Math.min(end + 1, range.end) - Math.max(start, range.start)) * range.dayWidth
  const remaining = (range.end - range.start) * range.dayWidth - left
  // Keep short tasks reachable when a whole day is only a few pixels.
  const width = Math.max(24, span - Math.min(4, range.dayWidth / 3))
  return { left, width: Math.min(remaining, width), clippedStart: start < range.start, clippedEnd: end >= range.end }
}
