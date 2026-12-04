import { PageIcon } from '@topia/core/page-icon'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from 'react'
import { CalendarMinus, ChevronLeft, ChevronRight, ListTree, Plus } from 'lucide-react'
import {
  requestsNewTab,
  type BlockProperties,
  type BlockRecord,
  type CalendarMode,
  type CalendarWeekStart,
  type DatabaseRecordColors,
  type PropertySchema
} from '@topia/core/shared'
import { addDays, isCalendarDay, localToday, readDateValue, recordTitleDisplay, shiftMonth, type DateValue } from '../date-value.js'
import { calendarColumnAt, hasCalendarDate, layoutCalendarMonth, layoutCalendarWeek, moveCalendarRecord, resizeCalendarRecord } from './calendar-layout.js'
import { SubItemCardList } from '../components/SubItemControls.js'
import type { SubItemCardRow } from './sub-item-layout.js'
import { useViewPopover } from '../components/use-view-popover.js'
import type { RecordActionTarget } from './RecordActions.js'
import { PropertyCell } from '../components/PropertyCell.js'
import type { PropertyRelationships, UpdateFormulaProperty } from '../types.js'
import { propertyIcon } from './property-icons.js'
import { CALENDAR_RECORD_MIME, CalendarUnscheduled } from './CalendarUnscheduled.js'

interface CalendarViewProps {
  dateProp?: PropertySchema
  mode: CalendarMode
  weekStart: CalendarWeekStart
  todayDay: string
  rememberedDay?: string
  rows: BlockRecord[]
  conditionalColors?: ReadonlyMap<string, DatabaseRecordColors>
  schema: Record<string, PropertySchema>
  properties: PropertySchema[]
  showPageIcon?: boolean
  relatedRowsById?: Record<string, BlockRecord>
  relationships?: PropertyRelationships
  onUpdateFormula?: UpdateFormulaProperty
  cardSubItems?: ReadonlyMap<string, readonly SubItemCardRow[]>
  onDeleteRow: (rowId: string) => void
  onRecordMenu: (target: RecordActionTarget) => void
  activeRecordMenuId?: string
  onNavigate: (day: string) => void
  onScheduleDate: (rowId: string, value: DateValue | null, expected: unknown) => Promise<void>
  onUpdateCell: (rowId: string, propId: string, value: unknown) => Promise<void>
  onCreateRow: (initialProps?: BlockProperties) => void
  onOpenRow: (rowId: string, newTab?: boolean) => void
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const CHIP_TOP = 32
const LANE_HEIGHT = 24
const monthLabel = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'long', timeZone: 'UTC' })
const weekLabel = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })

type Edge = 'start' | 'end'

interface CalendarDrag {
  id: string
  date?: string
  expected: unknown
}

interface ResizeGesture {
  pointerId: number
  rowId: string
  raw: unknown
  edge: Edge
}

function CalendarSubItems({ anchor, rows, onClose, onOpen }: {
  anchor: HTMLButtonElement
  rows: readonly SubItemCardRow[]
  onClose: (restoreFocus: boolean) => void
  onOpen: (id: string, newTab?: boolean) => void
}) {
  const panel = useViewPopover(anchor, onClose)
  useLayoutEffect(() => { panel.current?.querySelector('button')?.focus({ preventScroll: true }) }, [panel])
  return <div ref={panel} popover="manual" role="dialog" aria-label="Scheduled sub-items" data-db-popup="calendarSubItems"
    className="fixed inset-auto m-0 w-56 max-w-[calc(100vw-12px)] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
    <SubItemCardList rows={rows} onOpen={(id, newTab) => { onClose(false); onOpen(id, newTab) }} />
  </div>
}

export function CalendarView({
  dateProp, mode, weekStart, todayDay, rememberedDay, rows, conditionalColors, schema, properties, showPageIcon = true, relatedRowsById, relationships,
  cardSubItems, onDeleteRow, onRecordMenu, activeRecordMenuId, onNavigate, onScheduleDate, onUpdateCell, onCreateRow, onOpenRow, onUpdateFormula
}: CalendarViewProps) {
  const [localDay, setLocalDay] = useState(localToday)
  const anchorDay = rememberedDay && isCalendarDay(rememberedDay) ? rememberedDay : localDay
  const year = Number(anchorDay.slice(0, 4))
  const monthIndex = Number(anchorDay.slice(5, 7)) - 1
  const propertyId = dateProp?.id
  const detailProperties = properties.filter(prop => prop.id !== propertyId && prop.type !== 'checkbox')
  const checkboxes = properties.filter(prop => prop.type === 'checkbox')
  const extraHeight = (detailProperties.length + Number(checkboxes.length > 0)) * 23
  const laneHeight = LANE_HEIGHT + extraHeight
  const grid = useRef<HTMLDivElement>(null)
  const calendar = useRef<HTMLDivElement>(null)
  const noDateTrigger = useRef<HTMLButtonElement>(null)
  const noDateId = useId()
  const [showNoDate, setShowNoDate] = useState(false)
  const noDate = useMemo(() => propertyId ? rows.filter(row => !hasCalendarDate(row.properties[propertyId])) : [], [rows, propertyId])
  const resize = useRef<ResizeGesture | null>(null)
  const savingResize = useRef(false)
  const [draft, setDraft] = useState<{ rowId: string; value: DateValue }>()
  const [resizingId, setResizingId] = useState<string>()
  const [subItemMenu, setSubItemMenu] = useState<{ id: string; day: string; segmentStart: string; anchor: HTMLButtonElement }>()
  function openRecordMenu(rowId: string, anchor: HTMLElement, point?: RecordActionTarget['point']) {
    setSubItemMenu(undefined)
    const restore = anchor.closest('[data-calendar-event]')?.querySelector<HTMLElement>('[data-calendar-row]') ?? anchor
    onRecordMenu({ rowId, anchor, restore, point })
  }
  const subItemRows = subItemMenu?.day === anchorDay ? cardSubItems?.get(subItemMenu.id) : undefined
  const weeks = useMemo(() => {
    const displayRows = draft && propertyId ? rows.map(row => row.id === draft.rowId
      ? { ...row, properties: { ...row.properties, [propertyId]: draft.value } } : row) : rows
    return mode === 'week'
      ? layoutCalendarWeek(anchorDay, displayRows, propertyId, weekStart)
      : layoutCalendarMonth(year, monthIndex, displayRows, propertyId, weekStart)
  }, [draft, propertyId, rows, mode, anchorDay, weekStart, year, monthIndex])
  const pressed = useRef<{ id: string; date: string } | null>(null)
  const drag = useRef<CalendarDrag | null>(null)
  const pending = useRef(new Set<string>())
  const [draggingScheduled, setDraggingScheduled] = useState(false)
  const [over, setOver] = useState<string | null>(null)

  function endDrag() {
    pressed.current = null
    drag.current = null
    setDraggingScheduled(false)
    setOver(null)
  }

  function startDrag(event: DragEvent<HTMLButtonElement>, row: BlockRecord, date?: string) {
    if (!propertyId || row.format.page_locked || resize.current || pending.current.has(row.id) || savingResize.current) {
      event.preventDefault()
      return
    }
    event.stopPropagation()
    drag.current = { id: row.id, date, expected: row.properties[propertyId] }
    setDraggingScheduled(date !== undefined)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(CALENDAR_RECORD_MIME, row.id)
  }

  async function writeDate(rowId: string, value: DateValue | null, expected: unknown) {
    if (pending.current.has(rowId)) return false
    pending.current.add(rowId)
    try {
      await onScheduleDate(rowId, value, expected)
      return true
    } catch {
      // The view's write handler surfaces the error.
      return false
    } finally {
      pending.current.delete(rowId)
    }
  }

  function focusRecord(rowId: string, scheduled: boolean) {
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body && document.activeElement?.isConnected) return
      const selector = scheduled ? `[data-calendar-row="${CSS.escape(rowId)}"]` :
        `[data-calendar-unscheduled-row="${CSS.escape(rowId)}"] [data-record-navigation-id]`
      const target = calendar.current?.querySelector<HTMLElement>(selector) ?? noDateTrigger.current
      target?.focus({ preventScroll: true })
    })
  }

  function clearDate() {
    const source = drag.current
    if (!source?.date) return
    endDrag()
    void writeDate(source.id, null, source.expected).then(ok => { if (ok) focusRecord(source.id, false) })
  }

  function scheduleFromPicker(row: BlockRecord, raw: unknown) {
    if (!propertyId || !hasCalendarDate(raw)) return
    const value = readDateValue(raw)
    const day = value.start.slice(0, 10)
    void writeDate(row.id, value, row.properties[propertyId]).then(ok => {
      if (!ok || !calendar.current?.isConnected) return
      if (!weeks.some(week => week.days.some(cell => cell.date === day))) navigate(day)
      focusRecord(row.id, true)
    })
  }

  const endResize = useCallback((clearDraft = true) => {
    const gesture = resize.current
    resize.current = null
    if (clearDraft) setDraft(undefined)
    setResizingId(undefined)
    if (gesture && grid.current?.hasPointerCapture(gesture.pointerId)) grid.current.releasePointerCapture(gesture.pointerId)
  }, [])

  useEffect(() => {
    function cancel() {
      if (resize.current) endResize()
    }
    function keydown(event: KeyboardEvent) {
      if (!resize.current || event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      endResize()
    }
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', keydown, true)
    return () => {
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', keydown, true)
    }
  }, [endResize])

  function navigate(day: string) {
    endResize()
    setSubItemMenu(undefined)
    setLocalDay(day)
    onNavigate(day)
  }

  function step(delta: number) {
    try { navigate(mode === 'week' ? addDays(anchorDay, delta * 7) : shiftMonth(anchorDay, delta)) }
    catch (cause) { if (!(cause instanceof RangeError)) throw cause }
  }

  function dayAt(x: number, y: number): string | undefined {
    const week = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-calendar-week]')
    if (!week?.dataset.calendarWeek || !grid.current?.contains(week)) return
    return addDays(week.dataset.calendarWeek, calendarColumnAt(x, week.getBoundingClientRect()))
  }

  function startResize(event: PointerEvent<HTMLButtonElement>, row: BlockRecord, edge: Edge) {
    if (!propertyId || row.format.page_locked || pending.current.has(row.id) || event.button !== 0 || !event.isPrimary ||
        resize.current || savingResize.current || !grid.current) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus({ preventScroll: true })
    grid.current.setPointerCapture(event.pointerId)
    resize.current = { pointerId: event.pointerId, rowId: row.id, raw: row.properties[propertyId], edge }
    setResizingId(row.id)
  }

  function trackResize(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const gesture = resize.current
    if (!gesture || gesture.pointerId !== event.pointerId || !propertyId) return
    const targetDay = dayAt(event.clientX, event.clientY)
    const value = targetDay && resizeCalendarRecord(gesture.raw, gesture.edge, targetDay)
    if (!commit) {
      setDraft(previous => value ? previous?.value.start === value.start && previous.value.end === value.end
        ? previous : { rowId: gesture.rowId, value } : undefined)
      return
    }
    const row = rows.find(row => row.id === gesture.rowId)
    if (value && row && JSON.stringify(row.properties[propertyId]) === JSON.stringify(gesture.raw)) {
      endResize(false)
      savingResize.current = true
      setDraft({ rowId: row.id, value })
      void writeDate(row.id, value, gesture.raw).finally(() => {
        savingResize.current = false
        setDraft(previous => previous?.value === value ? undefined : previous)
      })
    } else {
      endResize()
    }
  }

  function resizeWithKeys(row: BlockRecord, edge: Edge, direction: number) {
    if (!propertyId || row.format.page_locked || resize.current || savingResize.current || pending.current.has(row.id)) return
    const raw = row.properties[propertyId]
    const date = readDateValue(raw)
    const day = (edge === 'start' ? date.start : date.end ?? date.start).slice(0, 10)
    if (!isCalendarDay(day)) return
    try {
      const value = resizeCalendarRecord(raw, edge, addDays(day, direction))
      if (!value) return
      savingResize.current = true
      void writeDate(row.id, value, raw).then(ok => {
        if (!ok) return
        requestAnimationFrame(() => {
          const handle = grid.current?.querySelector<HTMLButtonElement>(
            `[data-calendar-event="${CSS.escape(row.id)}"] [data-calendar-resize="${edge}"]`
          )
          if (document.activeElement === document.body) handle?.focus({ preventScroll: true })
        })
      }).finally(() => { savingResize.current = false })
    } catch (cause) { if (!(cause instanceof RangeError)) throw cause }
  }

  const weekdays = weekStart === 1 ? [...WEEKDAYS.slice(1), WEEKDAYS[0]] : WEEKDAYS
  const period = mode === 'week' ? weekLabel.formatRange(new Date(weeks[0].days[0].date), new Date(weeks[0].days[6].date)) :
    monthLabel.format(new Date(anchorDay))

  return (
    <div ref={calendar} data-calendar-view="" data-calendar-mode={mode} data-calendar-anchor={anchorDay} className="@container/calendar border-t border-[var(--border-subtle)] p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-semibold text-[var(--text-primary)]">
          {period}
        </span>
        <div className="flex items-center gap-1">
          {propertyId && <button ref={noDateTrigger} type="button" aria-label={`No date (${noDate.length})`}
            aria-expanded={showNoDate} aria-controls={showNoDate ? noDateId : undefined}
            onClick={() => setShowNoDate(value => !value)}
            className="mr-1 flex h-7 items-center gap-1.5 rounded px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-hover)]">
            <CalendarMinus size={14} aria-hidden /> No date <span className="tabular-nums">{noDate.length}</span>
          </button>}
          <button type="button" aria-label={'Previous ' + mode} onClick={() => step(-1)}
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--bg-hover)]">
            <ChevronLeft size={15} />
          </button>
          <button type="button" onClick={() => navigate(todayDay)}
            className="rounded px-2 py-1 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
            Today
          </button>
          <button type="button" aria-label={'Next ' + mode} onClick={() => step(1)}
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--bg-hover)]">
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className={showNoDate ? 'grid gap-3 @min-[860px]/calendar:grid-cols-[minmax(0,1fr)_224px]' : undefined}>
        {showNoDate && propertyId && <CalendarUnscheduled id={noDateId} propertyId={propertyId} rows={noDate}
          showIcon={showPageIcon} activeAction={activeRecordMenuId} isDraggingScheduled={draggingScheduled}
          onStartDrag={startDrag} onEndDrag={endDrag} onClearDate={clearDate} onSetDate={scheduleFromPicker}
          onClose={() => {
            setShowNoDate(false)
            noDateTrigger.current?.focus({ preventScroll: true })
          }} onOpen={onOpenRow} onActions={onRecordMenu} />}
        <div ref={grid} className={'min-w-0 border-t border-l border-[var(--border-subtle)] text-[12px]' +
          (showNoDate ? ' @min-[860px]/calendar:col-start-1 @min-[860px]/calendar:row-start-1' : '')}
          onPointerMove={event => trackResize(event, false)}
          onPointerUp={event => trackResize(event, true)}
          onPointerCancel={event => { if (resize.current?.pointerId === event.pointerId) endResize() }}
          onLostPointerCapture={event => { if (resize.current?.pointerId === event.pointerId) endResize() }}
          data-calendar-resizing={resizingId}>
          <div className="grid grid-cols-7">
            {weekdays.map(day => (
              <div key={day} data-calendar-weekday={day} className="border-r border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-2 py-1.5 text-center font-medium text-[var(--text-muted)]">
                {day}
              </div>
            ))}
          </div>
          {weeks.map(week => {
            function dateAt(x: number, weekElement: Element) {
              return week.days[calendarColumnAt(x, weekElement.getBoundingClientRect())].date
            }
            return (
              <div key={week.days[0].date} data-calendar-week={week.days[0].date} className="grid grid-cols-7"
                style={{ minHeight: Math.max(mode === 'week' ? 160 : 92, CHIP_TOP + week.laneCount * laneHeight + 6) }}
                onDragOver={event => {
                  if (!drag.current || !propertyId || !event.dataTransfer.types.includes(CALENDAR_RECORD_MIME)) return
                  event.preventDefault()
                  event.stopPropagation()
                  event.dataTransfer.dropEffect = 'move'
                  setOver(dateAt(event.clientX, event.currentTarget))
                }}
                onDragLeave={event => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(null)
                }}
                onDrop={event => {
                  const source = drag.current
                  if (!source || !propertyId || !event.dataTransfer.types.includes(CALENDAR_RECORD_MIME)) return
                  event.preventDefault()
                  event.stopPropagation()
                  const row = rows.find(item => item.id === source.id)
                  const target = dateAt(event.clientX, event.currentTarget)
                  endDrag()
                  if (!row) return
                  const value = source.date ? moveCalendarRecord(source.expected, source.date, target) : { start: target }
                  if (value) void writeDate(row.id, value, source.expected).then(ok => { if (ok) focusRecord(row.id, true) })
                }}>
                {week.days.map(cell => {
                  const isToday = cell.date === todayDay
                  return (
                    <div key={cell.date} data-calendar-date={cell.date}
                      className={`group relative min-w-0 shadow-[inset_-1px_-1px_0_var(--border-subtle)] ${over === cell.date ? 'bg-[var(--accent-blue)]/10' : cell.inMonth ? 'bg-[var(--bg-canvas)]' : 'bg-[var(--bg-sidebar)]/35'}`}>
                      <div className="flex items-center justify-between px-1.5 pt-1">
                        <button type="button" title="在该日期新建条目"
                          onClick={() => onCreateRow(propertyId ? { [propertyId]: { start: cell.date } } : {})}
                          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-hover)] focus-visible:opacity-100 group-hover:opacity-100">
                          <Plus size={12} />
                        </button>
                        <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11.5px] ${isToday ? 'bg-[var(--accent-red)] font-semibold text-white' : cell.inMonth ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]'}`}>
                          {cell.dayNum}
                        </span>
                      </div>
                      {cell.segments.map(segment => {
                        const { row, span, lane, continuesBefore, continuesAfter } = segment
                        const rowTitle = recordTitleDisplay(row.properties.title)
                        const title = rowTitle || 'Untitled'
                        const children = cardSubItems?.get(row.id)
                        const subItemsOpen = subItemMenu?.day === anchorDay && subItemMenu.id === row.id && subItemMenu.segmentStart === cell.date
                        const left = continuesBefore ? 0 : 3
                        const right = continuesAfter ? 0 : 3
                        return (
                          <div key={row.id} data-calendar-event={row.id} data-calendar-preview={draft?.rowId === row.id || undefined}
                            onContextMenu={event => {
                              const target = event.target as Element
                              if (target.closest('input, textarea, [contenteditable=true], [popover]')) return
                              event.preventDefault()
                              event.stopPropagation()
                              openRecordMenu(row.id, event.currentTarget, { x: event.clientX, y: event.clientY })
                            }}
                            className={`group/entry absolute z-10 rounded ${activeRecordMenuId === row.id ? 'ring-2 ring-[var(--accent-blue)]/45' : ''}`}
                            style={{ left, width: `calc(${span * 100}% - ${left + right}px)`, top: CHIP_TOP + lane * laneHeight }}>
                            <button type="button" draggable={!row.format.page_locked} title={title} data-conditional-color={conditionalColors?.get(row.id)?.record}
                              data-calendar-row={row.id} data-record-navigation-id={row.id} data-page-find-ignore={rowTitle ? undefined : ''} data-segment-start={cell.date} data-segment-end={segment.endDate}
                              aria-haspopup="dialog" aria-keyshortcuts="Shift+F10 Delete Backspace"
                              onKeyDown={event => {
                                if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
                                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                                  event.preventDefault()
                                  event.stopPropagation()
                                  openRecordMenu(row.id, event.currentTarget)
                                } else if (!event.shiftKey && (event.key === 'Delete' || event.key === 'Backspace')) {
                                  event.preventDefault()
                                  event.stopPropagation()
                                  if (!event.repeat) onDeleteRow(row.id)
                                }
                              }}
                              onClick={event => onOpenRow(row.id, requestsNewTab(event))}
                              onPointerDown={event => {
                                // Chromium can report the drag-start X after the drag threshold.
                                // Anchor the move to the day under the original press.
                                const grid = event.currentTarget.closest('[data-calendar-week]')
                                pressed.current = { id: row.id, date: grid ? dateAt(event.clientX, grid) : cell.date }
                              }}
                              onDragStart={event =>
                                startDrag(event, row, pressed.current?.id === row.id ? pressed.current.date : cell.date)}
                              onDragEnd={endDrag}
                              className={`block h-[21px] w-full cursor-pointer truncate border border-[var(--border-subtle)] bg-[var(--bg-elevated)] pl-2 text-left text-[12px] font-medium text-[var(--text-primary)] shadow-2xs hover:bg-[var(--bg-hover)] ${children?.length ? 'pr-7' : 'pr-2'} ${continuesBefore ? 'border-l-0' : 'rounded-tl'} ${continuesAfter ? 'border-r-0' : 'rounded-tr'} ${extraHeight ? '' : 'rounded-b'}`}>
                              {showPageIcon && row.format.page_icon && <span className="mr-1"><PageIcon value={row.format.page_icon} /></span>}{title}
                            </button>
                            {!!extraHeight && !continuesBefore && <div data-calendar-properties="" data-conditional-color={conditionalColors?.get(row.id)?.record}
                              className="rounded-b border border-t-0 border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5">
                              {detailProperties.map(property => <div key={property.id} data-card-property={property.id} className="h-[23px] min-w-0">
                                <PropertyCell row={row} property={property} schema={schema} relatedRowsById={relatedRowsById} relationships={relationships}
                                  compact onChange={value => void onUpdateCell(row.id, property.id, value)} onOpenRelatedRow={onOpenRow}
                                  onUpdateFormula={onUpdateFormula && ((expression, expected) => onUpdateFormula(property.id, expression, expected))} />
                              </div>)}
                              {checkboxes.length > 0 && <div className="topia-scroller flex h-[23px] items-center gap-1 overflow-x-auto [scrollbar-width:none]">
                                {checkboxes.map(property => {
                                  const Icon = propertyIcon(property)
                                  return <button key={property.id} data-card-property={property.id} type="button"
                                    aria-label={property.name} title={property.name} aria-pressed={row.properties[property.id] === true}
                                    onClick={() => void onUpdateCell(row.id, property.id, row.properties[property.id] !== true)}
                                    className="grid size-4 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] aria-pressed:text-[var(--accent-blue)]">
                                    <Icon size={12} aria-hidden />
                                  </button>
                                })}
                              </div>}
                            </div>}
                            {children && children.length > 0 && <button type="button" data-calendar-sub-items
                              aria-label={'Sub-items of ' + title} title={children.length + ' sub-items'} aria-haspopup="dialog" aria-expanded={subItemsOpen}
                              onClick={event => {
                                event.stopPropagation()
                                const anchor = event.currentTarget
                                setSubItemMenu(current => current?.anchor === anchor ? undefined : { id: row.id, day: anchorDay, segmentStart: cell.date, anchor })
                              }}
                              className="absolute top-0.5 right-2.5 grid h-[17px] w-4 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]">
                              <ListTree size={12} aria-hidden />
                            </button>}
                            {propertyId && !row.format.page_locked && (['start', 'end'] as const).map(edge => {
                              if (edge === 'start' ? continuesBefore : continuesAfter) return null
                              return <button key={edge} type="button" data-calendar-resize={edge}
                                aria-label={`Resize ${title} ${edge} date`} aria-keyshortcuts="ArrowLeft ArrowRight"
                                title={edge === 'start' ? 'Drag to change the start date' : 'Drag to change the end date'}
                                className={`group/edge absolute top-0 h-[21px] w-2 cursor-ew-resize touch-none focus-visible:outline-[var(--accent-blue)] ${edge === 'start' ? 'left-0' : 'right-0'}`}
                                onPointerDown={event => startResize(event, row, edge)}
                                onKeyDown={event => {
                                  if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
                                      (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
                                  event.preventDefault()
                                  event.stopPropagation()
                                  resizeWithKeys(row, edge, event.key === 'ArrowLeft' ? -1 : 1)
                                }}>
                                <span aria-hidden className={`absolute inset-y-1 w-0.5 rounded opacity-0 group-hover/entry:opacity-50 group-hover/edge:opacity-100 group-focus-visible/edge:opacity-100 ${edge === 'start' ? 'left-0.5' : 'right-0.5'} ${resizingId === row.id ? 'bg-[var(--accent-blue)]' : 'bg-[var(--text-muted)]'}`} />
                              </button>
                            })}
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      {subItemMenu?.anchor.isConnected && subItemRows && subItemRows.length > 0 && <CalendarSubItems anchor={subItemMenu.anchor} rows={subItemRows}
        onClose={restore => {
          setSubItemMenu(undefined)
          if (restore) subItemMenu.anchor.focus({ preventScroll: true })
        }} onOpen={onOpenRow} />}
    </div>
  )
}
