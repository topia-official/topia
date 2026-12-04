import {
  addDays, calendarTimeZone, DAY_MS, localToday, offsetSeconds, possibleInstants, shiftMonth,
  splitEndpoint, utcDay, wallSeconds, zonedWallSeconds
} from './calendar-endpoints.js'
import { civilDay } from './filter-operators.js'

interface DatabaseDate {
  start: string
  end?: string
  time_zone?: string
}

const MINUTE_MS = 60_000
const monthUnits = new Map([['months', 1], ['quarters', 3], ['years', 12]])
const durationUnits = new Map([['minutes', MINUTE_MS], ['hours', 60 * MINUTE_MS], ['days', DAY_MS], ['weeks', 7 * DAY_MS]])
const timezoneFormats = new Map<string, Intl.DateTimeFormat>()

function zoneFormat(zone: string): Intl.DateTimeFormat {
  const cached = timezoneFormats.get(zone)
  if (cached) return cached
  const format = calendarTimeZone(zone)
  if (timezoneFormats.size < 64) timezoneFormats.set(zone, format)
  return format
}

export function isDatabaseDate(value: unknown): value is DatabaseDate {
  return Boolean(value && typeof value === 'object' && 'start' in value && typeof value.start === 'string')
}

export function databaseDateText(value: DatabaseDate): string {
  return value.end ? value.start + ' → ' + value.end : value.start
}

export function parseFormulaDate(value: unknown): DatabaseDate | null {
  return typeof value === 'string' && civilDay(value) !== undefined ? { start: value } : null
}

function isoInstant(ms: number): string | undefined {
  const date = new Date(ms)
  if (!Number.isFinite(date.getTime())) return
  // A Date can represent years beyond the stored four-digit day format.
  const iso = date.toISOString()
  if (iso[0] !== '+' && iso[0] !== '-') return iso
}

export function readFormulaDate(value: unknown): DatabaseDate | null {
  if (isDatabaseDate(value)) return civilDay(value.start) === undefined ? null : value
  if (typeof value === 'number') {
    const start = isoInstant(value)
    return start ? { start } : null
  }
  return parseFormulaDate(value)
}

export function formulaCurrentDate(withTime: boolean, now: number): DatabaseDate | null {
  return withTime ? formulaDateFromTimestamp(now, false) : { start: localToday(new Date(now)) }
}

export function formulaDateFromTimestamp(value: unknown, roundToMinute = true): DatabaseDate | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const timestamp = roundToMinute ? Math.floor(value / MINUTE_MS) * MINUTE_MS : value
  if (!isoInstant(timestamp)) return null
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return { start: localEndpoint(timestamp, zone), time_zone: zone }
}

function localEndpoint(timestamp: number, zone: string): string {
  const wholeSeconds = Math.floor(timestamp / 1000)
  const wallClock = zonedWallSeconds(wholeSeconds, zoneFormat(zone))
  const wall = (wallClock - wholeSeconds) * 1000 + timestamp
  const offsetMinutes = (wallClock - wholeSeconds) / 60
  const iso = isoInstant(wall)
  if (!iso) throw new RangeError('Calculated date outside supported range')
  // Older named zones can have offsets finer than the ISO minute field.
  if (!Number.isInteger(offsetMinutes)) return isoInstant(timestamp) ?? iso
  const hours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0')
  const minutes = String(Math.abs(offsetMinutes) % 60).padStart(2, '0')
  const suffix = offsetMinutes === 0 ? 'Z' : (offsetMinutes < 0 ? '-' : '+') + hours + ':' + minutes
  return iso.replace(/(?:\.000)?Z$/, suffix)
}

function endpointTimestamp(value: string, zone?: string, local = true): number {
  const endpoint = splitEndpoint(value)
  const wall = wallSeconds(endpoint)
  const fraction = Number(endpoint.fraction ?? 0) * 1000
  if (endpoint.zone) return (wall - offsetSeconds(endpoint.zone)) * 1000 + fraction
  if (endpoint.timed && zone) return Math.min(...possibleInstants(wall, zoneFormat(zone))) * 1000 + fraction
  if (!local) return wall * 1000 + fraction
  const clock = endpoint.day + 'T' + endpoint.minutes + ':' + (endpoint.seconds ?? '00') + (endpoint.fraction ?? '')
  return Date.parse(clock)
}

export function databaseDateTimestamp(value: unknown, local = true): number | undefined {
  const date = readFormulaDate(value)
  if (!date) return
  try {
    return endpointTimestamp(date.start, date.time_zone, local)
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause
    return undefined
  }
}

export function formulaDateEndpoint(value: unknown, end: boolean): DatabaseDate | null {
  const date = readFormulaDate(value)
  if (!date) return null
  const endpoint = end && date.end ? date.end : date.start
  if (civilDay(endpoint) === undefined) return null
  return { start: endpoint, ...(date.time_zone && { time_zone: date.time_zone }) }
}

export function formulaDateRange(first: unknown, last: unknown): DatabaseDate | null {
  const from = formulaDateEndpoint(first, false), to = formulaDateEndpoint(last, false)
  const start = databaseDateTimestamp(from), end = databaseDateTimestamp(to)
  if (!from || !to || start === undefined || end === undefined || start > end) return null
  if (from.time_zone === to.time_zone) return { ...from, end: to.start }
  // Each endpoint may use a different named zone. Give timed endpoints an
  // explicit instant before combining them into one stored date range.
  return { start: from.start.length > 10 ? new Date(start).toISOString() : from.start,
    end: to.start.length > 10 ? new Date(end).toISOString() : to.start }
}

function shiftedEndpoint(value: string, amount: number, unit: string, zone?: string): string {
  const endpoint = splitEndpoint(value)
  const months = monthUnits.get(unit)
  if (months || unit === 'days' || unit === 'weeks') {
    const shifted = months ? shiftMonth(endpoint.day, amount * months) : addDays(endpoint.day, amount * (unit === 'weeks' ? 7 : 1))
    const next = shifted + value.slice(10)
    if (!zone || !endpoint.zone || !endpoint.timed || amount === 0) return next
    const original = endpointTimestamp(value, zone)
    const local = localEndpoint(original, zone)
    if (wallSeconds(splitEndpoint(local)) !== wallSeconds(endpoint)) return next
    const withoutOffset = next.slice(0, -endpoint.zone.length)
    return localEndpoint(endpointTimestamp(withoutOffset, zone), zone)
  }
  const delta = amount * durationUnits.get(unit)!
  if (endpoint.zone && !zone) {
    const shifted = wallSeconds(endpoint) * 1000 + Number(endpoint.fraction ?? 0) * 1000 + delta
    const clock = isoInstant(shifted)?.replace(/(?:\.000)?Z$/, '')
    if (!clock) throw new RangeError('Calculated date outside supported range')
    return clock + endpoint.zone
  }
  return localEndpoint(endpointTimestamp(value, zone) + delta, zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
}

export function shiftFormulaDate(value: unknown, amount: number, unit: string): DatabaseDate | null {
  const date = readFormulaDate(value)
  if (!date || !Number.isFinite(amount)) return null
  if (!monthUnits.has(unit) && !durationUnits.has(unit)) throw new RangeError('Unknown date unit: ' + unit)
  try {
    const start = shiftedEndpoint(date.start, Math.trunc(amount), unit, date.time_zone)
    const end = date.end && shiftedEndpoint(date.end, Math.trunc(amount), unit, date.time_zone)
    if (civilDay(start) === undefined || (end && civilDay(end) === undefined)) return null
    return { ...date, start, ...(end && { end }) }
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause
    return null
  }
}

export function formulaDateDifference(first: unknown, second: unknown, unit: string): number {
  const a = readFormulaDate(first), b = readFormulaDate(second)
  const left = databaseDateTimestamp(a), right = databaseDateTimestamp(b)
  if (!a || !b || left === undefined || right === undefined) return 0
  const monthsPerUnit = monthUnits.get(unit)
  if (monthsPerUnit) {
    const forward = left >= right
    const earlier = forward ? b : a, later = forward ? a : b
    const start = splitEndpoint(earlier.start).date, end = splitEndpoint(later.start).date
    const proposed = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth()
    const anniversary = databaseDateTimestamp(shiftFormulaDate(earlier, proposed, 'months'))
    const whole = Math.trunc(Math.max(0, proposed - Number(anniversary !== undefined && anniversary > Math.max(left, right))) / monthsPerUnit)
    return whole && (forward ? whole : -whole)
  }
  const interval = durationUnits.get(unit)
  if (!interval) throw new RangeError('Unknown date unit: ' + unit)
  if (interval >= DAY_MS) {
    const from = splitEndpoint(a.start), to = splitEndpoint(b.start)
    const zone = (point: typeof from, date: DatabaseDate) => date.time_zone ?? (point.zone ? offsetSeconds(point.zone) : undefined)
    const duration = (point: typeof from) => (wallSeconds(point) + Number(point.fraction ?? 0)) * 1000
    if (zone(from, a) === zone(to, b)) return Math.trunc((duration(from) - duration(to)) / interval) || 0
  }
  return Math.trunc((left - right) / interval) || 0
}
