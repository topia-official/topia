import { useState } from 'react'
import { buildDateValue, localToday, readDateDraft, readDateValue, setDraftStartDay } from '../date-value.js'
import { DateCalendar } from './DateCalendar.js'
import { PropertyPopover } from './PropertyPicker.js'
import { defaultDatePreferences, formatDate, type DatePreferences } from '../date-preferences.js'

function formatEndpoint(value: string, prefs: DatePreferences) {
  const day = value.slice(0, 10)
  const date = new Date(day + 'T00:00:00Z')
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day) return value
  // Show the saved wall-clock day and time, including the offset when present.
  // Converting an offset timestamp to the system zone could show a different day.
  const clock = value.slice(11)
  const localClock = prefs.hourCycle === '12'
    ? clock.replace(/^(\d{2})(:\d{2}(?::\d{2}(?:\.\d+)?)?)/,
      (_, hour: string, rest: string) => (Number(hour) % 12 || 12) + rest + (Number(hour) < 12 ? ' AM' : ' PM'))
    : clock
  const label = formatDate(date, prefs.dateFormat, true)
  return clock ? label + ' ' + localClock.replace(/Z$/, ' UTC').replace(/([+-]\d\d:\d\d)$/, ' $1') : label
}

export function formatPropertyDate(raw: unknown, prefs = defaultDatePreferences): string {
  const {start, end} = readDateValue(raw)
  if (!start) return ''
  return end ? formatEndpoint(start, prefs) + ' → ' + formatEndpoint(end, prefs) : formatEndpoint(start, prefs)
}

type Endpoint = 'start' | 'end'

interface Props {
  raw: unknown
  id: string
  label: string
  onChange: (value: unknown) => void
  onClose: (restoreFocus: boolean) => void
}

const fieldClass = 'selectable-text min-w-0 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-1 text-[12px] tabular-nums outline-none focus:border-[var(--accent-blue)]'
const buttonClass = 'rounded px-2 py-1 text-[12px] hover:bg-[var(--bg-hover)]'

export function DatePropertyPicker({raw, id, label, onChange, onClose}: Props) {
  const [initial] = useState(() => readDateDraft(raw))
  const [draft, setDraft] = useState(initial)
  const [endpoint, setEndpoint] = useState<Endpoint>('start')
  const active = draft.hasEnd ? endpoint : 'start'
  const activeDay = (active === 'end' ? draft.endDay : draft.startDay) || draft.startDay || localToday()

  let result: ReturnType<typeof buildDateValue> | undefined
  let invalid = ''
  try {
    result = buildDateValue(raw, draft)
  } catch (cause) {
    invalid = cause instanceof Error ? cause.message : 'Invalid date'
  }

  function setDay(part: Endpoint, day: string) {
    setDraft(previous => {
      if (part === 'end') return {...previous, endDay: day}
      const next = setDraftStartDay(previous, day)
      return next.hasEnd && !next.endDay ? {...next, endDay: day} : next
    })
  }

  function toggleEnd(enabled: boolean) {
    setEndpoint(enabled && draft.startDay ? 'end' : 'start')
    setDraft(previous => ({
      ...previous, hasEnd: enabled,
      endDay: enabled && (!previous.endDay || previous.endDay < previous.startDay) ? previous.startDay : previous.endDay,
      endTime: previous.endTime || previous.startTime
    }))
  }

  function toggleTime(enabled: boolean) {
    setDraft(previous => ({
      ...previous, includeTime: enabled,
      startTime: previous.startTime || '00:00',
      endTime: previous.endTime || previous.startTime || '00:00'
    }))
  }

  function save() {
    if (!result) return
    if (JSON.stringify(draft) !== JSON.stringify(initial) && JSON.stringify(result) !== JSON.stringify(readDateValue(raw))) {
      onChange(result)
    }
    onClose(true)
  }

  function fields(part: Endpoint) {
    const start = part === 'start'
    const name = start ? 'Start' : 'End'
    const timeKey = start ? 'startTime' : 'endTime'
    return <div className="flex items-end gap-1.5">
      <label className="min-w-0 flex-1">
        <span className="block text-[11px] text-[var(--text-secondary)]">{name} date</span>
        <input type="date" aria-label={name + ' date'} value={start ? draft.startDay : draft.endDay}
          className={fieldClass} onFocus={() => setEndpoint(part)}
          onChange={e => { setEndpoint(part); setDay(part, e.currentTarget.value) }} />
      </label>
      {draft.includeTime && <label className="w-[5.75rem] shrink-0">
        <span className="block text-[11px] text-[var(--text-secondary)]">{name} time</span>
        <input type="time" aria-label={name + ' time'} value={draft[timeKey]} className={fieldClass}
          onFocus={() => setEndpoint(part)}
          onChange={e => {
            const time = e.currentTarget.value
            setDraft(previous => ({...previous, [timeKey]: time}))
          }} />
      </label>}
    </div>
  }

  return <PropertyPopover kind="date" label={label} id={id} onClose={onClose}>
    <div className="space-y-2 p-1" onKeyDown={e => {
      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 &&
          e.target instanceof HTMLInputElement && ['date', 'time'].includes(e.target.type)) {
        e.preventDefault()
        e.stopPropagation()
        save()
      }
    }}>
      {fields('start')}
      {draft.hasEnd && fields('end')}
      <DateCalendar start={draft.startDay} end={draft.hasEnd ? draft.endDay : undefined} activeDay={activeDay}
        onPick={day => {
          setDay(active, day)
          if (active === 'start' && draft.hasEnd) setEndpoint('end')
        }} />
      <div className="space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
        <label className="flex items-center gap-2">
          <input type="checkbox" aria-label="Enable end date" checked={draft.hasEnd}
            onChange={e => toggleEnd(e.currentTarget.checked)} className="accent-[var(--accent-blue)]" />End date
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.includeTime} onChange={e => toggleTime(e.currentTarget.checked)}
            className="accent-[var(--accent-blue)]" aria-label="Include time" />Include time
        </label>
      </div>
      {draft.startDay && invalid && <div role="status" className="text-[12px] text-[var(--accent-red)]">{invalid}</div>}
      <div className="flex items-center gap-1 border-t border-[var(--border-subtle)] pt-1.5">
        <button type="button" className={buttonClass + ' mr-auto'} onClick={() => {
          if (initial.startDay || raw != null) onChange(null)
          onClose(true)
        }}>Clear</button>
        <button type="button" className={buttonClass} onClick={() => onClose(true)}>Cancel</button>
        <button type="button" disabled={!result} onClick={save}
          className="rounded bg-[var(--accent-blue)] px-2.5 py-1 text-[12px] text-white disabled:opacity-40">Save</button>
      </div>
    </div>
  </PropertyPopover>
}
