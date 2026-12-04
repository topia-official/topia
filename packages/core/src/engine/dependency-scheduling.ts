import type { BlockRecord } from '../types/block.js'
import { taskDependencyIds, type DatabaseDependencies, type DependencyScheduling } from '../types/collection.js'
import { addDays, DAY_MS, splitEndpoint, type CalendarEndpoint } from './calendar-endpoints.js'
import { databaseDateTimestamp, isDatabaseDate } from './formula-dates.js'

interface TaskDate {
  start: CalendarEndpoint
  end: CalendarEndpoint
  zone?: string
}

function taskDate(raw: unknown): TaskDate | undefined {
  const value = typeof raw === 'string' ? { start: raw } : raw
  if (!isDatabaseDate(value)) return
  const { start, end, time_zone } = value
  if (end != null && typeof end !== 'string') return
  try {
    const from = splitEndpoint(start)
    const to = splitEndpoint(end || start)
    if (to.day < from.day) return
    return { start: from, end: to, zone: typeof time_zone === 'string' ? time_zone : undefined }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
}

function dayNumber(point: CalendarEndpoint): number {
  return point.date.getTime() / DAY_MS
}

function endDifference(before: TaskDate | undefined, after: TaskDate): number {
  if (!before) return 1
  const days = dayNumber(after.end) - dayNumber(before.end)
  if (days !== 0) return days
  // A date without a clock occupies the entire last day.
  const time = (value: TaskDate) => value.end.timed
    ? timestamp(value.end, value.zone)
    : (dayNumber(value.end) + 1) * DAY_MS
  return (time(after) ?? 0) - (time(before) ?? 0)
}

function clock(point: CalendarEndpoint): string {
  return point.minutes + ':' + (point.seconds ?? '00') + (point.fraction ?? '') + (point.zone ?? '')
}

function timestamp(point: CalendarEndpoint, zone?: string, day = point.day): number | undefined {
  return databaseDateTimestamp({ start: day + 'T' + clock(point), time_zone: zone }, false)
}

function firstAllowedOffset(predecessor: TaskDate, target: TaskDate): number {
  const day = dayNumber(predecessor.end)
  const sameDay = day - dayNumber(target.start)
  if (predecessor.end.timed && target.start.timed) {
    const end = timestamp(predecessor.end, predecessor.zone)
    const start = timestamp(target.start, target.zone, predecessor.end.day)
    if (end !== undefined && start !== undefined && end <= start) return sameDay
  }
  return sameDay + 1
}

function weekday(day: number): boolean {
  const dow = ((day + 4) % 7 + 7) % 7
  return dow !== 0 && dow !== 6
}

function shiftDate(raw: unknown, delta: number): unknown {
  const move = (value: string) => addDays(value.slice(0, 10), delta) + value.slice(10)
  if (typeof raw === 'string') return move(raw)
  if (isDatabaseDate(raw)) return { ...raw, start: move(raw.start), ...(raw.end ? { end: move(raw.end) } : {}) }
  return raw
}

/** Plan automatic edits from a single snapshot. Explicitly edited cells keep their requested values. */
export function planDependencyDateShifts(
  config: DatabaseDependencies, settings: DependencyScheduling, edits: ReadonlyMap<string, unknown>,
  read: (id: string) => BlockRecord | undefined
): Map<string, unknown> {
  const shifted = new Map<string, unknown>()
  if (!config.enabled || settings.mode === 'manual' || !edits.size) return shifted
  const { date_property: property, avoid_weekends: avoidWeekends } = settings
  const records = new Map<string, BlockRecord | undefined>()
  const previous = new Map<string, TaskDate | undefined>()
  const proposed = new Map<string, TaskDate | undefined>()
  const row = (id: string) => {
    if (!records.has(id)) {
      const record = read(id)
      records.set(id, record?.alive && record.type === 'page' ? record : undefined)
    }
    return records.get(id)
  }
  const oldDate = (id: string) => {
    if (!previous.has(id)) previous.set(id, taskDate(row(id)?.properties[property]))
    return previous.get(id)
  }
  for (const [id, value] of edits) if (row(id)) proposed.set(id, taskDate(value))

  const affected = new Map<string, string[]>()
  const pending = [...proposed].filter(([id, date]) => date && endDifference(oldDate(id), date) !== 0).map(([id]) => id)
  // Stop following a branch without a date. It cannot transmit a change in an end date.
  while (pending.length) {
    const id = pending.pop()!
    const record = row(id)
    if (!record || affected.has(id) || !(proposed.has(id) ? proposed.get(id) : oldDate(id))) continue
    affected.set(id, [...new Set(taskDependencyIds(record, config.successor_property))])
    for (const next of affected.get(id)!) pending.push(next)
  }

  const incoming = new Map<string, number>()
  for (const id of affected.keys()) incoming.set(id, 0)
  for (const successors of affected.values()) {
    for (const id of successors) if (incoming.has(id)) incoming.set(id, incoming.get(id)! + 1)
  }
  const ordered = [...incoming].filter(([, count]) => count === 0).map(([id]) => id)
  for (let index = 0; index < ordered.length; index++) {
    const id = ordered[index]
    for (const next of affected.get(id)!) {
      const count = incoming.get(next)
      if (count === undefined) continue
      incoming.set(next, count - 1)
      if (count === 1) ordered.push(next)
    }
    if (edits.has(id)) continue
    const original = oldDate(id)!
    const record = row(id)!
    let minimum = -Infinity
    let desired = -Infinity
    for (const blocker of taskDependencyIds(record, config.predecessor_property)) {
      const before = oldDate(blocker)
      const after = proposed.has(blocker) ? proposed.get(blocker) : before
      if (!after) continue
      const earliest = firstAllowedOffset(after, original)
      minimum = Math.max(minimum, earliest)
      const change = endDifference(before, after)
      if (settings.mode === 'overlap') {
        if (change > 0 && earliest > 0) desired = 0
      } else if (change !== 0) {
        desired = Math.max(desired, before ? dayNumber(after.end) - dayNumber(before.end) : 0)
      }
    }
    if (!Number.isFinite(desired)) continue
    let delta = Math.max(minimum, desired)
    if (delta === 0) continue
    if (avoidWeekends) {
      const start = dayNumber(original.start)
      const end = dayNumber(original.end)
      while (!weekday(start + delta) || !weekday(end + delta)) delta++
    }
    if (delta === 0) continue
    const value = shiftDate(record.properties[property], delta)
    shifted.set(id, value)
    proposed.set(id, taskDate(value))
  }
  return shifted
}
