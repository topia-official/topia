import {
  addDays, calendarDate, clockPattern, DAY_MS, localToday, splitEndpoint, validateCalendarRange,
  type RichText
} from '@topia/core/shared'

export { addDays, isCalendarDay, localToday, shiftMonth } from '@topia/core/shared'

export function recordTitleDisplay(title: RichText | undefined): string {
  if (!Array.isArray(title)) return ''
  const today = localToday()
  return title.map(([text, marks]) => {
    const mention = marks?.find(mark => mark[0] === 'd' && mark[1].date_format === 'relative')
    if (mention?.[0] !== 'd') return text
    const { start_date } = mention[1]
    if (start_date === today) return '@Today'
    if (start_date === addDays(today, -1)) return '@Yesterday'
    if (start_date === addDays(today, 1)) return '@Tomorrow'
    return text
  }).join('')
}

export interface DateValue {
  start: string
  end?: string
  time_zone?: string
  [key: string]: unknown
}

export interface DateDraft {
  startDay: string
  endDay: string
  startTime: string
  endTime: string
  hasEnd: boolean
  includeTime: boolean
}

export interface DateEdit {
  startDay?: string
  endDay?: string | null
  startTime?: string | null
  endTime?: string | null
}

export function readDateValue(raw: unknown): DateValue {
  if (typeof raw === 'string') return { start: raw }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { start: '' }
  const { start, end, ...metadata } = raw as Record<string, unknown>
  return { ...metadata, start: typeof start === 'string' ? start : '', ...(typeof end === 'string' && end ? { end } : {}) }
}

function setClock(endpoint: string, time: string | null | undefined): string {
  if (time === undefined) return endpoint
  const day = endpoint.slice(0, 10)
  if (time === null) return day
  const match = clockPattern.exec(time)
  if (!match) throw new RangeError('Enter a valid time')
  const original = clockPattern.exec(endpoint.slice(11))
  // Minute controls only replace HH:mm. An explicitly supplied seconds field
  // replaces both seconds and their fraction; a supplied offset replaces the old one.
  const seconds = match[2] ?? original?.[2]
  const fraction = match[2] === undefined ? original?.[3] : match[3]
  const separator = /^[Tt ]$/.test(endpoint[10] ?? '') ? endpoint[10] : 'T'
  return day + separator + match[1] + (seconds === undefined ? '' : ':' + seconds) +
    (fraction ?? '') + (match[4] ?? original?.[4] ?? '')
}

export function editDateValue(raw: unknown, patch: DateEdit): DateValue {
  const original = readDateValue(raw)
  const startDay = patch.startDay ?? original.start.slice(0, 10)
  const newDay = calendarDate(startDay)
  const start = setClock(startDay + original.start.slice(10), patch.startTime)
  const from = splitEndpoint(start)
  let end = original.end
  if (patch.endDay === null) end = undefined
  else if (patch.endDay !== undefined) {
    calendarDate(patch.endDay)
    end = patch.endDay + (original.end ?? start).slice(10)
  } else if (end && patch.startDay !== undefined && startDay !== original.start.slice(0, 10)) {
    const days = (newDay.getTime() - calendarDate(original.start.slice(0, 10)).getTime()) / DAY_MS
    end = addDays(end.slice(0, 10), days) + end.slice(10)
  }
  const result = { ...original, start }
  if (end) {
    result.end = setClock(end, patch.endTime)
  } else {
    if (patch.endTime != null) throw new RangeError('Choose an end day before setting its time')
    delete result.end
  }
  validateCalendarRange(from, result.end ? splitEndpoint(result.end) : undefined, original.time_zone)
  return result
}

export function moveDateStart(raw: unknown, day: string): DateValue {
  return editDateValue(raw, { startDay: day })
}

export function readDateDraft(raw: unknown): DateDraft {
  const { start, end } = readDateValue(raw)
  return {
    startDay: start.slice(0, 10), endDay: (end ?? start).slice(0, 10),
    startTime: start.slice(11, 16) || '00:00', endTime: (end ?? start).slice(11, 16) || '00:00',
    hasEnd: Boolean(end), includeTime: start.length > 10 || Boolean(end && end.length > 10)
  }
}

export function setDraftStartDay(draft: DateDraft, day: string): DateDraft {
  let endDay = draft.hasEnd ? draft.endDay : day
  if (draft.hasEnd && draft.startDay && endDay) {
    // Let text fields hold incomplete dates while typing; validate on commit.
    try {
      const delta = (calendarDate(day).getTime() - calendarDate(draft.startDay).getTime()) / DAY_MS
      endDay = addDays(endDay, delta)
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }
  return { ...draft, startDay: day, endDay }
}

export function buildDateValue(raw: unknown, draft: DateDraft): DateValue {
  const original = readDateDraft(raw)
  const changedTime = (clock: string, before: string) =>
    !draft.includeTime ? null : clock === before && original.includeTime ? undefined : clock
  return editDateValue(raw, {
    startDay: draft.startDay, startTime: changedTime(draft.startTime, original.startTime),
    endDay: draft.hasEnd ? draft.endDay : null,
    endTime: draft.hasEnd ? changedTime(draft.endTime, original.endTime) : null
  })
}
