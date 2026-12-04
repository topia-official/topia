export const DAY_MS = 86_400_000
export const clockPattern = /^((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?$/i

function formatDay(year: number, month: number, day: number): string {
  if (!Number.isInteger(year) || year < 0 || year > 9999) throw new RangeError('Day outside supported range')
  return [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
}

export function utcDay(date: Date): string {
  return formatDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

function parseCalendarDay(day: string): Date | undefined {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined
  const [year, month, number] = day.split('-').map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, number)
  if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === number) return date
}

export function isCalendarDay(day: string): boolean {
  return parseCalendarDay(day) !== undefined
}

export function calendarDate(day: string): Date {
  const date = parseCalendarDay(day)
  if (!date) throw new RangeError('Enter a valid day (YYYY-MM-DD)')
  return date
}

export function localToday(now = new Date()): string {
  return formatDay(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function addDays(day: string, delta: number): string {
  if (!Number.isSafeInteger(delta)) throw new RangeError('Expected a whole number of days')
  return utcDay(new Date(calendarDate(day).getTime() + delta * DAY_MS))
}

export function shiftMonth(day: string, delta: number): string {
  if (!Number.isSafeInteger(delta)) throw new RangeError('Expected a whole number of months')
  const date = calendarDate(day)
  const wanted = date.getUTCDate()
  // Day zero is the target month's last day. Avoid January 31 rolling into March.
  date.setUTCMonth(date.getUTCMonth() + delta + 1, 0)
  date.setUTCDate(Math.min(wanted, date.getUTCDate()))
  return utcDay(date)
}

export function splitEndpoint(value: string) {
  const day = value.slice(0, 10)
  const date = calendarDate(day)
  const timed = value.length > 10
  if (timed && !/^[Tt ]$/.test(value[10])) throw new RangeError('Invalid date and time')
  const match = clockPattern.exec(timed ? value.slice(11) : '00:00')
  if (!match) throw new RangeError('Invalid time or UTC offset')
  const [, minutes, seconds, fraction, zone] = match
  return { day, date, timed, minutes, seconds, fraction, zone }
}

export type CalendarEndpoint = ReturnType<typeof splitEndpoint>

export function wallSeconds(endpoint: CalendarEndpoint): number {
  const [hours, minutes] = endpoint.minutes.split(':').map(Number)
  return endpoint.date.getTime() / 1000 + hours * 3600 + minutes * 60 + Number(endpoint.seconds ?? 0)
}

export function offsetSeconds(zone: string): number {
  if (zone.toUpperCase() === 'Z') return 0
  const digits = zone.slice(1).replace(':', '')
  return (zone[0] === '-' ? -1 : 1) * (Number(digits.slice(0, 2)) * 3600 + Number(digits.slice(2)) * 60)
}

export function zonedWallSeconds(instant: number, format: Intl.DateTimeFormat): number {
  const parts = format.formatToParts(instant * 1000)
  const fields = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]))
  const date = calendarDate(formatDay(fields.year, fields.month, fields.day))
  return date.getTime() / 1000 + fields.hour * 3600 + fields.minute * 60 + fields.second
}

export function possibleInstants(wall: number, format: Intl.DateTimeFormat): number[] {
  const offsets = [-86400, 0, 86400].map(delta => {
    const sample = wall + delta
    return zonedWallSeconds(sample, format) - sample
  })
  const candidates = [...new Set(offsets)].map(offset => wall - offset)
    .filter(instant => zonedWallSeconds(instant, format) === wall)
  if (!candidates.length) throw new RangeError('This local time does not exist in the selected time zone')
  return candidates
}

export function calendarTimeZone(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
}

export function validateCalendarRange(start: CalendarEndpoint, end?: CalendarEndpoint, zone?: string): void {
  const needsZone = zone && (start.timed || end?.timed) && (!start.zone || (end && !end.zone))
  const format = needsZone ? calendarTimeZone(zone) : undefined
  const instants = (point: CalendarEndpoint) => {
    const wall = wallSeconds(point)
    if (point.zone) return [wall - offsetSeconds(point.zone)]
    return format ? possibleInstants(wall, format) : [wall]
  }
  // At a DST fold, accept either occurrence if it makes a valid range.
  const from = Math.min(...instants(start))
  if (!end) return
  const to = Math.max(...instants(end))
  const subsecond = (point: CalendarEndpoint) => (point.fraction ?? '').replace(/0+$/, '').replace(/^\./, '')
  if (from > to || (from === to && subsecond(start) > subsecond(end))) {
    throw new RangeError('End must be on or after start')
  }
}
