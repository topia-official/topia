import type { DatabaseTemplateRepeat } from '../types/block.js'
import { addDays, calendarDate, calendarTimeZone, DAY_MS, isCalendarDay, shiftMonth, utcDay, zonedWallSeconds } from './calendar-endpoints.js'

export function readTemplateRepeat(value: unknown): DatabaseTemplateRepeat | undefined {
  if (!value || typeof value !== 'object') return
  const { frequency, interval, startDay, time, timeZone, dateProperty } = value as DatabaseTemplateRepeat
  if (!['day', 'week', 'month', 'year'].includes(frequency) || !Number.isInteger(interval) || interval < 1 || interval > 365 ||
      !isCalendarDay(startDay) || startDay < '1900-01-01' || typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      typeof timeZone !== 'string' || !timeZone || timeZone.length > 80 ||
      (dateProperty !== undefined && (typeof dateProperty !== 'string' || !dateProperty))) return
  try {
    calendarTimeZone(timeZone)
  } catch {
    return
  }
  return { frequency, interval, startDay, time, timeZone, ...(dateProperty && { dateProperty }) }
}

export function lastDueTemplateDay(schedule: DatabaseTemplateRepeat, now: Date): string {
  const wall = new Date(zonedWallSeconds(now.getTime() / 1000, calendarTimeZone(schedule.timeZone)) * 1000).toISOString()
  const day = wall.slice(0, 10)
  return wall.slice(11, 16) >= schedule.time ? day : addDays(day, -1)
}

export function nextTemplateDay(schedule: DatabaseTemplateRepeat, after: string | undefined): string {
  const { startDay, frequency, interval } = schedule
  if (!after || after < startDay) return startDay
  const start = calendarDate(startDay), last = calendarDate(after)
  if (frequency === 'day' || frequency === 'week') {
    const days = interval * (frequency === 'week' ? 7 : 1)
    return utcDay(new Date(start.getTime() + (Math.floor((last.getTime() - start.getTime()) / (DAY_MS * days)) + 1) * days * DAY_MS))
  }
  const months = interval * (frequency === 'year' ? 12 : 1)
  const difference = (last.getUTCFullYear() - start.getUTCFullYear()) * 12 + last.getUTCMonth() - start.getUTCMonth()
  const offset = Math.floor(difference / months) * months
  const inMonth = shiftMonth(startDay, offset)
  return inMonth > after ? inMonth : shiftMonth(startDay, offset + months)
}
