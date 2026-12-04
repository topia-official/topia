import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, isCalendarDay, localToday, shiftMonth } from '../date-value.js'
import { useDatePreferences, weekOffset } from '../date-preferences.js'

interface Props {
  start: string
  end?: string
  activeDay: string
  onPick: (day: string) => void
}

const monthLabel = new Intl.DateTimeFormat(undefined, {month: 'long', year: 'numeric', timeZone: 'UTC'})
const weekdayLabel = new Intl.DateTimeFormat(undefined, {weekday: 'narrow', timeZone: 'UTC'})
const weekdayName = new Intl.DateTimeFormat(undefined, {weekday: 'long', timeZone: 'UTC'})
const weekdays = Array.from({length: 7}, (_, i) => new Date(Date.UTC(2023, 0, 1 + i)))

function calendarStep(day: string, delta: number, unit: 'month' | 'day'): string {
  try {
    return unit === 'month' ? shiftMonth(day, delta) : addDays(day, delta)
  } catch (cause) {
    if (cause instanceof RangeError) return day
    throw cause
  }
}

export function DateCalendar({ start, end, activeDay, onPick }: Props) {
  const { weekStart } = useDatePreferences()
  const today = localToday()
  const initial = isCalendarDay(activeDay) ? activeDay : isCalendarDay(start) ? start : today
  const [cursor, setCursor] = useState(initial)
  const calendar = useRef<HTMLDivElement>(null)
  const restoreDayFocus = useRef(false)
  const month = cursor.slice(0, 7)
  const first = month + '-01'
  const firstMillis = Date.parse(first)
  const dayOffset = weekOffset(new Date(firstMillis).getUTCDay(), weekStart)
  const heading = monthLabel.format(new Date(first))
  const rangeEnd = end && end >= start ? end : start

  useLayoutEffect(() => { setCursor(initial) }, [initial])
  useLayoutEffect(() => {
    if (restoreDayFocus.current) {
      restoreDayFocus.current = false
      calendar.current?.querySelector<HTMLElement>('[data-day="' + cursor + '"]')?.focus({preventScroll: true})
    }
  }, [cursor])

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    const weekday = weekOffset(new Date(day).getUTCDay(), weekStart)
    let next: string
    switch (event.key) {
      case 'ArrowLeft': next = calendarStep(day, -1, 'day'); break
      case 'ArrowRight': next = calendarStep(day, 1, 'day'); break
      case 'ArrowUp': next = calendarStep(day, -7, 'day'); break
      case 'ArrowDown': next = calendarStep(day, 7, 'day'); break
      case 'Home': next = calendarStep(day, -weekday, 'day'); break
      case 'End': next = calendarStep(day, 6 - weekday, 'day'); break
      case 'PageUp': next = calendarStep(day, event.shiftKey ? -12 : -1, 'month'); break
      case 'PageDown': next = calendarStep(day, event.shiftKey ? 12 : 1, 'month'); break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    if (next !== cursor && isCalendarDay(next)) {
      restoreDayFocus.current = true
      setCursor(next)
    }
  }

  function browse(delta: number) {
    const next = calendarStep(cursor, delta, 'month')
    if (isCalendarDay(next)) setCursor(next)
  }

  return <div ref={calendar} className="py-1">
    <div className="mb-1 flex items-center gap-0.5 px-1">
      <span aria-live="polite" className="mr-auto text-[13px] font-medium">{heading}</span>
      <button type="button" aria-label="Previous month" onClick={() => browse(-1)}
        className="grid size-6 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><ChevronLeft size={14} /></button>
      <button type="button" onClick={() => { setCursor(today); onPick(today) }}
        className="rounded px-1 py-0.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">Today</button>
      <button type="button" aria-label="Next month" onClick={() => browse(1)}
        className="grid size-6 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><ChevronRight size={14} /></button>
    </div>
    <div role="grid" aria-label={heading}>
      <div role="row" className="grid grid-cols-7">
        {[...weekdays.slice(weekStart), ...weekdays.slice(0, weekStart)].map(date => <span key={date.getUTCDate()} role="columnheader" aria-label={weekdayName.format(date)}
          className="py-1 text-center text-[11px] text-[var(--text-muted)]">{weekdayLabel.format(date)}</span>)}
      </div>
      {Array.from({length: 6}, (_, week) => <div key={week} role="row" className="grid grid-cols-7">
        {Array.from({length: 7}, (_, weekday) => {
          const millis = firstMillis + (week * 7 + weekday - dayOffset) * 86_400_000
          const date = new Date(millis)
          if (date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999) return <div key={weekday} role="gridcell" aria-disabled="true" />
          const day = date.toISOString().slice(0, 10)
          const boundary = day === start || day === end
          const inRange = Boolean(start && day >= start && day <= rangeEnd)
          return <div key={day} role="gridcell" aria-selected={inRange} data-in-range={inRange || undefined}
            data-start={day === start || undefined} data-end={day === rangeEnd || undefined}
            className="my-px data-[in-range]:bg-[var(--accent-blue)]/12 data-[start]:rounded-l data-[end]:rounded-r">
            <button type="button" data-day={day} aria-label={day} aria-current={day === today ? 'date' : undefined}
              data-boundary={boundary || undefined} data-muted={day.slice(0, 7) !== month || undefined}
              tabIndex={day === cursor ? 0 : -1} onKeyDown={e => navigate(e, day)}
              onClick={() => { setCursor(day); onPick(day) }}
              className="relative h-7 w-full rounded text-xs tabular-nums hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent-blue)] data-[muted]:text-[var(--text-muted)] data-[boundary]:bg-[var(--accent-blue)] data-[boundary]:text-white">
              {Number(day.slice(8))}
              {day === today && <span aria-hidden className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current" />}
            </button>
          </div>
        })}
      </div>)}
    </div>
  </div>
}
