import { useId, useRef, useState, type DragEvent } from 'react'
import { CalendarPlus, FileText, Search, X } from 'lucide-react'
import { PageIcon } from '@topia/core/page-icon'
import { requestsNewTab, type BlockRecord } from '@topia/core/shared'
import { DatePropertyPicker } from '../components/DatePropertyPicker.js'
import { recordTitleDisplay } from '../date-value.js'
import type { RecordActionTarget } from './RecordActions.js'

interface Props {
  id: string
  propertyId: string
  rows: BlockRecord[]
  showIcon: boolean
  activeAction?: string
  isDraggingScheduled: boolean
  onStartDrag: (event: DragEvent<HTMLButtonElement>, row: BlockRecord) => void
  onEndDrag: () => void
  onClearDate: () => void
  onSetDate: (row: BlockRecord, value: unknown) => void
  onClose: () => void
  onOpen: (id: string, newTab?: boolean) => void
  onActions: (target: RecordActionTarget) => void
}

const control = 'grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]'
export const CALENDAR_RECORD_MIME = 'application/x-topia-calendar-row'

export function CalendarUnscheduled({
  id, propertyId, rows, showIcon, activeAction, isDraggingScheduled, onStartDrag, onEndDrag, onClearDate, onSetDate,
  onClose, onOpen, onActions
}: Props) {
  const [query, setQuery] = useState('')
  const [over, setOver] = useState(false)
  const normalized = query.trim().toLocaleLowerCase()
  const visible = normalized ? rows.filter(row => (recordTitleDisplay(row.properties.title) || 'Untitled').toLocaleLowerCase().includes(normalized)) : rows
  const isTarget = (event: DragEvent<HTMLElement>) => isDraggingScheduled && event.dataTransfer.types.includes(CALENDAR_RECORD_MIME)
  return <aside id={id} data-calendar-unscheduled="" data-calendar-unschedule-over={over && isDraggingScheduled || undefined}
    aria-label="Records without a date"
    className="min-w-0 self-start rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 data-[calendar-unschedule-over=true]:ring-2 data-[calendar-unschedule-over=true]:ring-[var(--accent-blue)] @min-[860px]/calendar:col-start-2 @min-[860px]/calendar:row-start-1"
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }}
    onDragOver={event => {
      if (!isTarget(event)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'
      setOver(true)
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false)
    }}
    onDrop={event => {
      if (!isTarget(event)) return
      event.preventDefault()
      event.stopPropagation()
      setOver(false)
      onClearDate()
    }}>
    <header className="flex items-center gap-2 px-3 pb-1 pt-2">
      <h3 className="min-w-0 flex-1 text-[13px] font-medium">No date <span className="ml-1 text-xs font-normal text-[var(--text-secondary)]">{rows.length}</span></h3>
      <button type="button" className={control} aria-label="Close unscheduled records" onClick={onClose}><X size={14} aria-hidden /></button>
    </header>
    {(rows.length > 4 || Boolean(query)) && <label className="mx-2 mb-1 flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 text-[var(--text-secondary)]">
      <Search size={13} aria-hidden />
      <input aria-label="Search undated records" placeholder="Search…" value={query} onChange={event => setQuery(event.target.value)}
        className="selectable-text min-w-0 flex-1 bg-transparent py-1.5 text-xs text-[var(--text-primary)] outline-none" />
    </label>}
    {isDraggingScheduled && <div className="mx-2 my-1 rounded border border-dashed border-[var(--accent-blue)] px-2 py-1.5 text-xs text-[var(--text-secondary)]">
      Drop to clear the date
    </div>}
    {visible.length ? <ul className="topia-scroller max-h-[min(60dvh,400px)] min-w-0 overflow-y-auto px-2 pb-2">
      {visible.map(row => <UnscheduledRow key={row.id} row={row} propertyId={propertyId} showIcon={showIcon} selected={activeAction === row.id}
        onStartDrag={onStartDrag} onEndDrag={onEndDrag} onSetDate={onSetDate} onOpen={onOpen} onActions={onActions} />)}
    </ul> : <p role="status" className="px-3 pb-3 pt-1 text-xs text-[var(--text-secondary)]">
      {rows.length ? 'No matching records' : 'All visible records have a date.'}
    </p>}
  </aside>
}

function UnscheduledRow({ row, propertyId, showIcon, selected, onStartDrag, onEndDrag, onSetDate, onOpen, onActions }:
  Pick<Props, 'propertyId' | 'showIcon' | 'onStartDrag' | 'onEndDrag' | 'onSetDate' | 'onOpen' | 'onActions'> &
  { row: BlockRecord; selected: boolean }) {
  const [open, setOpen] = useState(false)
  const picker = useRef<HTMLButtonElement>(null)
  const id = useId()
  const title = recordTitleDisplay(row.properties.title) || 'Untitled'
  const label = 'Set date for ' + title
  return <li data-calendar-unscheduled-row={row.id}
    className={'flex min-w-0 gap-1 rounded text-[13px] ' + (selected ? 'bg-[var(--accent-blue)]/10' : 'hover:bg-[var(--bg-hover)]')}>
    <button type="button" title={title} draggable={!row.format.page_locked}
      data-record-navigation-id={row.id} aria-keyshortcuts="Shift+F10"
      className="flex min-w-0 flex-1 items-center gap-1.5 truncate rounded px-1.5 py-1 text-left focus-visible:outline-[var(--accent-blue)]"
      onClick={event => onOpen(row.id, requestsNewTab(event))}
      onContextMenu={event => {
        event.preventDefault()
        event.stopPropagation()
        onActions({ rowId: row.id, anchor: event.currentTarget, restore: event.currentTarget, point: { x: event.clientX, y: event.clientY } })
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
            (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey))) return
        event.preventDefault()
        event.stopPropagation()
        onActions({ rowId: row.id, anchor: event.currentTarget, restore: event.currentTarget })
      }}
      onDragStart={event => onStartDrag(event, row)} onDragEnd={onEndDrag}>
      {showIcon && <span className="shrink-0 text-[var(--text-muted)]" aria-hidden><PageIcon value={row.format.page_icon} fallback={<FileText size={13} />} /></span>}
      <span className="truncate">{title}</span>
    </button>
    {!row.format.page_locked && <div className="relative shrink-0">
      <button ref={picker} type="button" data-layer-trigger className={control}
        title={label} aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen(value => !value)}><CalendarPlus size={14} aria-hidden /></button>
      {open && <DatePropertyPicker id={id} label={label} raw={row.properties[propertyId]}
        onChange={value => onSetDate(row, value)} onClose={restore => {
          setOpen(false)
          if (restore) picker.current?.focus({ preventScroll: true })
        }} />}
    </div>}
  </li>
}
