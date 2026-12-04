import type { BlockRecord, CalendarWeekStart } from '@topia/core/shared'
import { editDateValue, isCalendarDay, moveDateStart, readDateValue, type DateValue } from '../date-value.js'

const DAY_MS = 86_400_000

function dayNumber(value: unknown): number | undefined {
  if (typeof value !== 'string') return
  const day = value.slice(0, 10)
  if (isCalendarDay(day)) return Date.parse(day) / DAY_MS
}

function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

function startDay(raw: unknown) {
  return dayNumber(raw && typeof raw === 'object' && 'start' in raw ? raw.start : raw)
}

export function hasCalendarDate(raw: unknown): boolean {
  return startDay(raw) !== undefined
}

export function moveCalendarRecord(raw: unknown, grabbedDay: string, targetDay: string) {
  const start = startDay(raw)
  if (start === undefined || grabbedDay === targetDay || !isCalendarDay(grabbedDay) || !isCalendarDay(targetDay)) return
  const delta = (Date.parse(targetDay) - Date.parse(grabbedDay)) / DAY_MS
  try {
    return moveDateStart(raw, isoDay(start + delta))
  } catch (error) {
    // Legacy timestamps and shifted ranges may fail date validation at drop time.
    if (error instanceof RangeError) return
    throw error
  }
}

export function resizeCalendarRecord(raw: unknown, edge: 'start' | 'end', targetDay: string): DateValue | undefined {
  const current = readDateValue(raw)
  const start = current.start.slice(0, 10)
  const end = (current.end ?? current.start).slice(0, 10)
  if (![start, end, targetDay].every(isCalendarDay)) return
  const startDay = edge === 'start' ? (targetDay < end ? targetDay : end) : start
  const endDay = edge === 'end' ? (targetDay > start ? targetDay : start) : end
  if (startDay === start && endDay === end) return
  try {
    return editDateValue(current, { startDay, endDay })
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause
    if (startDay !== endDay) return
    // Old start and end clocks may cross when shrunk onto the same day.
    const fixed = edge === 'start' ? current.end ?? current.start : current.start
    try { return editDateValue({ ...current, start: fixed, end: fixed }, {}) }
    catch (cause) { if (!(cause instanceof RangeError)) throw cause }
  }
}

export function calendarColumnAt(clientX: number, bounds: { left: number; width: number }): number {
  return Math.max(0, Math.min(6, Math.floor(7 * (clientX - bounds.left) / bounds.width)))
}

interface WeekSegment {
  row: BlockRecord
  endDate: string
  span: number
  lane: number
  continuesBefore: boolean
  continuesAfter: boolean
}

export function layoutCalendarMonth(year: number, month: number, rows: BlockRecord[], propertyId?: string, weekStart: CalendarWeekStart = 0) {
  // Use UTC day numbers as calendar coordinates, including across daylight-saving changes.
  const first = new Date(0)
  first.setUTCFullYear(year, month, 1)
  const monthStart = first.getTime() / DAY_MS
  const gridStart = monthStart - (first.getUTCDay() - weekStart + 7) % 7
  first.setUTCMonth(first.getUTCMonth() + 1)
  const monthEnd = first.getTime() / DAY_MS
  const weekCount = Math.ceil((monthEnd - gridStart) / 7)
  return layoutCalendarWeeks(gridStart, weekCount, rows, propertyId, day => day >= monthStart && day < monthEnd)
}

export function layoutCalendarWeek(day: string, rows: BlockRecord[], propertyId?: string, weekStart: CalendarWeekStart = 0) {
  const anchor = Date.parse(day)
  const gridStart = anchor / DAY_MS - (new Date(anchor).getUTCDay() - weekStart + 7) % 7
  return layoutCalendarWeeks(gridStart, 1, rows, propertyId, () => true)
}

function layoutCalendarWeeks(gridStart: number, weekCount: number, rows: BlockRecord[], propertyId: string | undefined, inMonth: (day: number) => boolean) {
  const weeks = Array.from({ length: weekCount }, (_, index) => ({
    laneCount: 0,
    days: Array.from({ length: 7 }, (_, column) => {
      const day = gridStart + index * 7 + column
      const date = isoDay(day)
      return { date, dayNum: Number(date.slice(8)), inMonth: inMonth(day), segments: [] as WeekSegment[] }
    })
  }))
  if (!propertyId) return weeks

  // The supplied rows already follow the view's sort rules. Reserve a lane below
  // all earlier events on each covered day, reusing lanes on disjoint days.
  const nextLane = Array<number>(weekCount * 7).fill(0)
  for (const row of rows) {
    const raw = row.properties[propertyId]
    const start = startDay(raw)
    if (start === undefined) continue
    const end = Math.max(start, dayNumber(raw && typeof raw === 'object' && 'end' in raw ? raw.end : undefined) ?? start)
    let firstCell = Math.max(0, start - gridStart)
    const lastCell = Math.min(nextLane.length - 1, end - gridStart)
    while (firstCell <= lastCell) {
      const column = firstCell % 7
      const span = Math.min(7 - column, lastCell - firstCell + 1)
      const lane = Math.max(...nextLane.slice(firstCell, firstCell + span))
      nextLane.fill(lane + 1, firstCell, firstCell + span)
      const week = weeks[Math.floor(firstCell / 7)]
      week.laneCount = Math.max(week.laneCount, lane + 1)
      week.days[column].segments.push({
        row, span, lane, endDate: week.days[column + span - 1].date,
        continuesBefore: start < gridStart + firstCell,
        continuesAfter: end > gridStart + firstCell + span - 1
      })
      firstCell += span
    }
  }
  return weeks
}
