import { useState } from 'react'
import { addDays, isCalendarDay, localToday, type DateMention } from '@topia/core/shared'
import { useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'

interface Props {
  anchor: MenuAnchor
  date?: DateMention
  onSave: (date: DateMention) => void
  onClose: (reason: 'escape' | 'outside') => void
}

const field = 'min-w-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-sm'

export function DateMentionMenu({ anchor, date, onSave, onClose }: Props) {
  const today = localToday()
  const [start, setStart] = useState(date?.start_date ?? today)
  const [end, setEnd] = useState(date?.end_date ?? '')
  const [time, setTime] = useState(date?.start_time ?? '')
  const [endTime, setEndTime] = useState(date?.end_time ?? '')
  const ref = useMenuPosition<HTMLFormElement>(anchor, 'below')
  useMenuDismiss(ref, onClose, true)
  const invalidRange = Boolean(end && (end < start || end === start && time && endTime && endTime < time))
  const valid = isCalendarDay(start) && (!end || isCalendarDay(end)) && !invalidRange && (!end || !endTime || !!time)

  return (
    <form ref={ref} role="dialog" aria-label={date ? '编辑行内日期' : '插入行内日期'} data-editor-menu="date"
      className="topia-scroller fixed z-50 w-[290px] space-y-3 overflow-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 shadow-xl"
      onSubmit={event => {
        event.preventDefault()
        if (!valid) return
        onSave({
          type: end ? time ? 'datetimerange' : 'daterange' : time ? 'datetime' : 'date',
          start_date: start,
          ...(end && { end_date: end }),
          ...(time && { start_time: time, ...(date?.time_zone && { time_zone: date.time_zone }) }),
          ...(end && time && endTime && { end_time: endTime }),
          ...(date?.date_format && { date_format: date.date_format })
        })
      }}>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setStart(today)} className="rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]">今天</button>
        <button type="button" onClick={() => setStart(addDays(today, 1))} className="rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]">明天</button>
      </div>
      <div className="grid grid-cols-[auto_1fr] items-center gap-2 text-sm">
        <label className="contents"><span>开始日期</span><input autoFocus type="date" required className={field}
          value={start} onChange={event => setStart(event.target.value)} /></label>
        <label className="contents"><span>时间</span><input type="time" step="1" className={field}
          value={time} onChange={event => { setTime(event.target.value); if (!event.target.value) setEndTime('') }} /></label>
        <label className="contents"><span>结束日期</span><input type="date" min={start} className={field}
          value={end} onChange={event => { setEnd(event.target.value); if (!event.target.value) setEndTime('') }} /></label>
        {end && time && <label className="contents"><span>结束时间</span><input type="time" step="1" className={field}
          value={endTime} onChange={event => setEndTime(event.target.value)} /></label>}
      </div>
      {invalidRange && <p role="alert" className="text-xs text-[var(--accent-red)]">结束时间需在开始时间之后。</p>}
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={() => onClose('escape')} className="rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]">取消</button>
        <button type="submit" disabled={!valid} className="rounded bg-[var(--accent-blue)] px-3 py-1 text-xs text-white disabled:opacity-50">
          {date ? '保存' : '插入'}
        </button>
      </div>
    </form>
  )
}
