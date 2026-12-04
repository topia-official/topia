import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, FileText, GitBranch, ListPlus, PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react'
import {
  TIMELINE_SCALES, planDependencyDateShifts, requestsNewTab, richTextToPlainText,
  type BlockProperties, type BlockRecord, type DatabaseRecordColors, type PropertySchema, type TimelineLayoutEdit, type TimelineScale
} from '@topia/core/shared'
import { addDays, isCalendarDay, localToday, moveDateStart, readDateValue } from '../date-value.js'
import { resizeCalendarRecord } from './calendar-layout.js'
import { SubItemToggle, type SubItemViewControls } from '../components/SubItemControls.js'
import { TimelineDependencyLines, TimelineDependencyPicker, TimelineDependencyPreview, type TimelineDependencyControls,
  type TimelineDependencyDirection } from './TimelineDependencies.js'
import { useTimelineDependencyDrag } from './use-timeline-dependency-drag.js'
import {
  clipTimelineBar, getTimelineRange, stepTimeline, timelineDate, timelineDay, TIMELINE_FIRST_DAY, TIMELINE_LAST_DAY
} from './timeline-layout.js'

interface TimelineViewProps {
  dateProp: PropertySchema
  scale: TimelineScale
  showTaskList: boolean
  rememberedDay?: string
  rows: BlockRecord[]
  conditionalColors?: ReadonlyMap<string, DatabaseRecordColors>
  subItems?: SubItemViewControls
  dependencies?: TimelineDependencyControls
  onNavigate: (day: string) => void
  onLayoutChange: (edit: TimelineLayoutEdit) => Promise<void>
  onUpdateCell: (rowId: string, propId: string, value: unknown) => Promise<void>
  onCreateRow: (initialProps?: BlockProperties) => void
  onOpenRow: (rowId: string, newTab?: boolean) => void
}

const labels: Record<TimelineScale, string> = {
  day: 'Day', week: 'Week', biweek: '2 weeks', month: 'Month', quarter: 'Quarter', year: 'Year'
}
const navButton = 'grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
const ROW_HEIGHT = 38
const GRID_HEADER_HEIGHT = 34
const rowClass = 'h-[38px] border-b border-[var(--border-subtle)]'
const weekdayClass = 'border-r border-[var(--border-subtle)]/50'

type DragMode = 'move' | 'start' | 'end'
interface Preview {
  rowId: string
  start: number
  end: number
  mode: DragMode
}

function draftDate(raw: unknown, preview: Preview) {
  return preview.mode === 'move' ? moveDateStart(raw, timelineDate(preview.start)) :
    resizeCalendarRecord(raw, preview.mode, timelineDate(preview[preview.mode]))
}

export function TimelineView({
  dateProp, scale, showTaskList, rememberedDay, rows, conditionalColors, subItems, dependencies, onNavigate, onLayoutChange, onUpdateCell, onCreateRow, onOpenRow
}: TimelineViewProps) {
  const [localAnchor, setLocalAnchor] = useState(localToday)
  const anchor = rememberedDay && isCalendarDay(rememberedDay) ? rememberedDay : localAnchor
  const today = timelineDay(localToday())!
  const range = useMemo(() => getTimelineRange(anchor, scale), [anchor, scale])
  const { start: rangeStart, end: rangeEnd, dayWidth, ticks } = range
  const width = (rangeEnd - rangeStart) * dayWidth
  const widths = ticks.map(tick => (tick.end - tick.day) * dayWidth)
  const pane = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const anchoredScroll = useRef(0)
  const release = useRef<() => void>(undefined)
  const saving = useRef(false)
  const savingLayout = useRef(false)
  const creatingSubItem = useRef(false)
  const savingDependency = useRef(false)
  const currentRows = useRef(rows)
  currentRows.current = rows
  const [preview, setPreview] = useState<Preview | null>(null)
  const [layoutError, setLayoutError] = useState('')
  const [dependencyPicker, setDependencyPicker] = useState<{ id: string; anchor: HTMLButtonElement; direction: TimelineDependencyDirection }>()
  const candidateRows = dependencies?.candidates
  const dependencyRows = useMemo(() => new Map(candidateRows?.map(row => [row.id, row])), [candidateRows])
  const dependencyDrag = useTimelineDependencyDrag(grid, pane, dependencyRows)
  const connection = dependencyDrag.preview
  const configuration = dependencies?.config
  const schedule = dependencies?.scheduling
  const previewShifts = useMemo(() => {
    if (!preview || !configuration || !schedule || schedule.mode === 'manual' || schedule.date_property !== dateProp.id) return
    const raw = dependencyRows.get(preview.rowId)?.properties[dateProp.id]
    if (!raw) return
    try {
      const draft = draftDate(raw, preview)
      if (draft) return planDependencyDateShifts(configuration, schedule, new Map([[preview.rowId, draft]]), id => dependencyRows.get(id))
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }, [configuration, dateProp.id, dependencyRows, preview, schedule])

  useEffect(() => () => release.current?.(), [])
  useLayoutEffect(() => { dependencyDrag.cancel() }, [anchor, scale, showTaskList, configuration?.enabled])
  useLayoutEffect(() => {
    if (connection?.sourceId) setDependencyPicker(undefined)
  }, [connection?.sourceId])
  useLayoutEffect(() => {
    const scroller = pane.current
    if (!scroller) return
    const left = (timelineDay(anchor)! - rangeStart) * dayWidth
    scroller.scrollLeft = left < scroller.clientWidth - 36 ? 0 : Math.max(0, left - scroller.clientWidth * 0.28)
    anchoredScroll.current = scroller.scrollLeft
  }, [anchor, scale, rangeStart, dayWidth])

  function navigate(day: string) {
    release.current?.()
    dependencyDrag.cancel()
    setDependencyPicker(undefined)
    if (day === anchor && pane.current) pane.current.scrollLeft = anchoredScroll.current
    setLocalAnchor(day)
    onNavigate(day)
  }

  function step(direction: -1 | 1) {
    try { navigate(stepTimeline(anchor, scale, direction)) }
    catch (cause) {
      if (!(cause instanceof RangeError)) throw cause
      navigate(timelineDate(direction === -1 ? TIMELINE_FIRST_DAY : TIMELINE_LAST_DAY))
    }
  }

  async function changeLayout(edit: TimelineLayoutEdit) {
    if (savingLayout.current) return
    savingLayout.current = true
    release.current?.()
    dependencyDrag.cancel()
    setDependencyPicker(undefined)
    setLayoutError('')
    const scroller = pane.current
    if (edit.kind === 'scale' && scroller && Math.abs(scroller.scrollLeft - anchoredScroll.current) > 2) {
      const visible = rangeStart + Math.floor((scroller.scrollLeft + scroller.clientWidth * 0.28) / dayWidth)
      navigate(timelineDate(Math.min(rangeEnd - 1, visible)))
    }
    try { await onLayoutChange(edit) }
    catch (cause) { setLayoutError(cause instanceof Error ? cause.message : String(cause)) }
    finally { savingLayout.current = false }
  }

  function addItem() {
    const end = timelineDate(Math.min(TIMELINE_LAST_DAY, timelineDay(anchor)! + 2))
    onCreateRow({ [dateProp.id]: { start: anchor, end } })
  }

  async function addSubItem(row: BlockRecord) {
    if (!subItems || creatingSubItem.current) return
    creatingSubItem.current = true
    setLayoutError('')
    try {
      const inherited = readDateValue(row.properties[dateProp.id])
      const date = isCalendarDay(inherited.start.slice(0, 10)) ? inherited : {
        start: anchor, end: timelineDate(Math.min(TIMELINE_LAST_DAY, timelineDay(anchor)! + 2))
      }
      onOpenRow(await subItems.onAdd(row.id, { [dateProp.id]: date }))
    } catch (cause) {
      setLayoutError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      creatingSubItem.current = false
    }
  }

  function startDrag(event: MouseEvent, row: BlockRecord, mode: DragMode, start: number, end: number) {
    if (event.button !== 0 || saving.current || dependencyDrag.isActive()) return
    event.stopPropagation()
    event.preventDefault()
    release.current?.()
    const startX = event.clientX
    const scrollLeft = pane.current?.scrollLeft ?? 0
    const raw = row.properties[dateProp.id]
    const initial = { rowId: row.id, start, end, mode }
    const at = (clientX: number): Preview => {
      const scrolled = (pane.current?.scrollLeft ?? 0) - scrollLeft
      const delta = Math.round((clientX - startX + scrolled) / dayWidth)
      if (mode === 'start') return { ...initial, start: Math.max(TIMELINE_FIRST_DAY, Math.min(end, start + delta)) }
      if (mode === 'end') return { ...initial, end: Math.min(TIMELINE_LAST_DAY, Math.max(start, end + delta)) }
      const bounded = Math.max(TIMELINE_FIRST_DAY - start, Math.min(TIMELINE_LAST_DAY - end, delta))
      return { ...initial, start: start + bounded, end: end + bounded }
    }
    const move = (event: globalThis.MouseEvent) => {
      const next = at(event.clientX)
      setPreview(current => current?.start === next.start && current.end === next.end ? current : next)
    }
    const cleanup = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape, true)
      release.current = undefined
    }
    const cancel = () => {
      cleanup()
      setPreview(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      cancel()
    }
    const up = (event: globalThis.MouseEvent) => {
      const next = at(event.clientX)
      const current = currentRows.current.find(item => item.id === row.id)
      if ((next.start === start && next.end === end) || !current ||
          JSON.stringify(current.properties[dateProp.id]) !== JSON.stringify(raw)) {
        cancel()
        return
      }
      cleanup()
      try {
        const value = draftDate(raw, next)
        if (value) {
          saving.current = true
          setPreview(next)
          void onUpdateCell(row.id, dateProp.id, value).finally(() => {
            saving.current = false
            setPreview(null)
          })
        } else setPreview(null)
      } catch (cause) {
        setPreview(null)
        if (!(cause instanceof RangeError)) throw cause
      }
    }
    release.current = cancel
    setPreview(initial)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
  }

  function resizeWithKeys(row: BlockRecord, edge: 'start' | 'end', direction: -1 | 1) {
    if (saving.current || release.current || dependencyDrag.isActive()) return
    const raw = row.properties[dateProp.id]
    const date = readDateValue(raw)
    const day = (edge === 'start' ? date.start : date.end ?? date.start).slice(0, 10)
    try {
      const value = resizeCalendarRecord(raw, edge, addDays(day, direction))
      if (!value) return
      saving.current = true
      void onUpdateCell(row.id, dateProp.id, value).finally(() => { saving.current = false })
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause
    }
  }

  const tasks = useMemo(() => rows.map(row => {
    const date = readDateValue(row.properties[dateProp.id])
    const start = timelineDay(date.start)
    const end = start === undefined ? undefined : Math.max(start, timelineDay(date.end) ?? start)
    const forward = start !== undefined && start >= rangeEnd ? start : end
    const editing = preview?.rowId === row.id ? preview : undefined
    const shifted = previewShifts?.has(row.id) ? readDateValue(previewShifts.get(row.id)) : undefined
    const from = editing?.start ?? (shifted ? timelineDay(shifted.start) : start)
    const to = editing?.end ?? (shifted ? timelineDay(shifted.end ?? shifted.start) : end)
    const bar = from !== undefined && to !== undefined ? clipTimelineBar(from, to, range) : undefined
    return { row, start, end, forward, from, to, bar, editing, shifted, title: richTextToPlainText(row.properties.title) }
  }), [rows, dateProp.id, preview, previewShifts, range, rangeEnd])
  const showBranchControls = !showTaskList && subItems && tasks.some(({row}) => Boolean(subItems.rows.get(row.id)?.children))

  function branchToggle(row: BlockRecord, compact = false) {
    const branch = subItems?.rows.get(row.id)
    if (!branch || !subItems) return null
    return <SubItemToggle row={branch} compact={compact} title={compact ? richTextToPlainText(row.properties.title) || 'Untitled' : undefined}
      onToggle={collapsed => subItems.onToggle(row.id, collapsed)} />
  }

  function dependencyButton(row: BlockRecord, title: string, inBar = false) {
    const opened = dependencyPicker?.id === row.id && dependencyPicker.direction === 'predecessor'
    return <button type="button" aria-haspopup="dialog" aria-expanded={opened} title="Edit task dependencies"
      aria-label={'Edit dependencies for ' + (title || 'Untitled')} data-timeline-dependency-trigger
      onMouseDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        const anchor = event.currentTarget
        setDependencyPicker(opened ? undefined : { id: row.id, anchor, direction: 'predecessor' })
      }}
      className={inBar ? 'mr-2 grid size-5 shrink-0 place-items-center rounded hover:bg-[var(--bg-hover)]' :
        navButton + (opened ? '' : ' opacity-0 group-hover/task:opacity-100 group-focus-within/task:opacity-100')}>
      <GitBranch size={13} aria-hidden />
    </button>
  }

  function openSuccessors(id: string, anchor: HTMLButtonElement) {
    setDependencyPicker(current => current?.anchor === anchor ? undefined : { id, anchor, direction: 'successor' })
  }

  async function connect(source: string, target: string) {
    if (!dependencies || savingDependency.current) return
    savingDependency.current = true
    try { await dependencies.onLink(source, target, 'successor', true) }
    catch (cause) { setLayoutError(cause instanceof Error ? cause.message : String(cause)) }
    finally { savingDependency.current = false }
  }

  const dependencyRow = dependencyPicker && rows.find(row => row.id === dependencyPicker.id)

  return (
    <div data-timeline-view="" data-timeline-scale={scale} data-timeline-anchor={anchor}
      data-timeline-start={timelineDate(rangeStart)} data-timeline-end={timelineDate(rangeEnd - 1)}
      className="border-t border-[var(--border-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[var(--border-subtle)] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-0.5">
          <button type="button" className={navButton} aria-label="Previous timeline period" onClick={() => step(-1)}>
            <ChevronLeft size={14} aria-hidden />
          </button>
          <button type="button" onClick={() => navigate(timelineDate(today))}
            className="rounded px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">Today</button>
          <button type="button" className={navButton} aria-label="Next timeline period" onClick={() => step(1)}>
            <ChevronRight size={14} aria-hidden />
          </button>
          <span className="ml-1 tabular-nums text-[var(--text-muted)]">{timelineDate(rangeStart)} — {timelineDate(rangeEnd - 1)}</span>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={(showTaskList ? 'Hide' : 'Show') + ' timeline task list'}
            title={(showTaskList ? 'Hide' : 'Show') + ' task list'} onClick={() => void changeLayout({kind: 'task_list', shown: !showTaskList})}
            className={navButton}>
            {showTaskList ? <PanelLeftClose size={15} aria-hidden /> : <PanelLeftOpen size={15} aria-hidden />}
          </button>
          {!showTaskList && <button type="button" className={navButton} title="New timeline item" aria-label="New timeline item" onClick={addItem}>
            <Plus size={14} aria-hidden />
          </button>}
          <select aria-label="Timeline scale" value={scale}
            className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 text-[var(--text-primary)]"
            onChange={event => {
              const next = TIMELINE_SCALES.find(value => value === event.currentTarget.value)
              if (next) void changeLayout({ kind: 'scale', scale: next })
            }}>
            {TIMELINE_SCALES.map(value => <option value={value} key={value}>{labels[value]}</option>)}
          </select>
        </div>
      </div>
      {layoutError && <p role="alert" className="px-3 py-1 text-xs text-[var(--accent-red)]">{layoutError}</p>}

      <div className="flex min-w-0 overflow-hidden">
        {showTaskList && <div data-timeline-task-list="" className="w-[clamp(130px,30%,220px)] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/35">
          <div className="flex h-[34px] items-center border-b border-[var(--border-subtle)] px-3 text-[11.5px] text-[var(--text-muted)]">Item</div>
          {tasks.map(({row, start, forward, title}) => <div key={row.id} data-timeline-task={row.id} data-record-navigation-id={row.id} data-page-find-region=""
            data-sub-item-depth={subItems?.rows.get(row.id)?.depth} data-conditional-color={conditionalColors?.get(row.id)?.record}
            className={rowClass + ' group/task flex min-w-0 items-center pr-1 hover:bg-[var(--bg-hover)]'}>
            {branchToggle(row)}
            <button type="button" title={title || 'Untitled'} onClick={event => onOpenRow(row.id, requestsNewTab(event))}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-3 text-left text-[13px] focus-visible:outline-[var(--accent-blue)]">
              <span className="shrink-0" aria-hidden>{<PageIcon value={row.format.page_icon} fallback={<FileText size={13} className="text-[var(--text-muted)]" />} />}</span>
              <span className="truncate">{title || <span data-page-find-ignore="">Untitled</span>}</span>
            </button>
            {subItems && <button type="button" aria-label="Add sub-item" title="Add sub-item"
              onClick={() => void addSubItem(row)}
              className={navButton + ' opacity-0 group-hover/task:opacity-100 group-focus-within/task:opacity-100'}>
              <ListPlus size={14} aria-hidden />
            </button>}
            {dependencies && dependencyButton(row, title)}
            {start !== undefined && start < rangeStart && <button type="button" className={navButton} data-timeline-jump="before"
              title={timelineDate(start)} aria-label={`Jump to start of ${title || 'Untitled'}`} onClick={() => navigate(timelineDate(start))}>
              <ChevronLeft size={14} aria-hidden />
            </button>}
            {forward !== undefined && forward >= rangeEnd && <button type="button" className={navButton} data-timeline-jump="after"
              title={timelineDate(forward)} aria-label={`Jump to ${forward === start ? 'start' : 'end'} of ${title || 'Untitled'}`}
              onClick={() => navigate(timelineDate(forward))}>
              <ChevronRight size={14} aria-hidden />
            </button>}
          </div>)}
          <button type="button" onClick={addItem}
            className="flex h-[34px] w-full items-center gap-1.5 px-3 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)]">
            <Plus size={13} aria-hidden /> New item
          </button>
        </div>}

        {showBranchControls && <div data-timeline-sub-item-rail className="w-7 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/35">
          <div aria-hidden className="h-[34px] border-b border-[var(--border-subtle)]" />
          {tasks.map(({row}) => <div key={row.id} className={rowClass + ' grid place-items-center'}>
            {branchToggle(row, true)}
          </div>)}
        </div>}

        <div ref={pane} data-timeline-scroll="" className="topia-scroller relative min-w-0 flex-1 overflow-x-auto">
          <div ref={grid} style={{ width }} data-timeline-grid="" className="relative">
            <div className="flex h-[34px] border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/35">
              {ticks.map((tick, index) => <div key={tick.day}
                data-timeline-tick={timelineDate(tick.day)} data-timeline-tick-end={timelineDate(tick.end - 1)}
                style={{ width: widths[index] }}
                className={`${weekdayClass} flex shrink-0 flex-col items-center justify-center truncate text-[10.5px] ${today >= tick.day && today < tick.end ? 'font-semibold text-[var(--accent-red)]' : 'text-[var(--text-muted)]'}`}>
                {tick.month && <span className="text-[9px] leading-none uppercase">{tick.month}</span>}
                <span>{tick.label}</span>
              </div>)}
            </div>
            <div aria-hidden data-timeline-gridlines="" className="pointer-events-none absolute inset-x-0 top-[34px] bottom-0 flex">
              {ticks.map((tick, index) => <div key={tick.day} style={{ width: widths[index] }}
                className={weekdayClass + (tick.weekend ? ' bg-[var(--bg-sidebar)]/25' : '')} />)}
            </div>
            {today >= rangeStart && today < rangeEnd && <div aria-hidden
              style={{ left: (today - rangeStart + 0.5) * dayWidth }}
              className="pointer-events-none absolute top-[34px] bottom-0 z-10 w-0.5 bg-[var(--accent-red)]/70" />}
            {dependencies && <TimelineDependencyLines tasks={tasks} predecessorProperty={dependencies.config.predecessor_property}
              width={width} rowHeight={ROW_HEIGHT} headerHeight={GRID_HEADER_HEIGHT} />}
            {connection && <TimelineDependencyPreview preview={connection} width={width} height={GRID_HEADER_HEIGHT + tasks.length * ROW_HEIGHT} />}
            {tasks.map(({row, start, end, from, to, bar, editing, shifted, title}) => {
              const target = connection?.target?.id === row.id ? connection.target.state : undefined
              const source = connection?.sourceId === row.id
              const insideHandle = Boolean(bar && bar.left + bar.width + 16 > width)
              const outgoingOpen = dependencyPicker?.id === row.id && dependencyPicker.direction === 'successor'
              return <div key={row.id} className={rowClass + ' relative flex items-center'} data-timeline-lane={row.id}
                title={start === undefined ? 'Double-click a date to schedule' : undefined}
                onDoubleClick={event => {
                  if (start !== undefined) return
                  const offset = event.clientX - event.currentTarget.getBoundingClientRect().left
                  const day = Math.max(rangeStart, Math.min(rangeEnd - 1, rangeStart + Math.floor(offset / dayWidth)))
                  void onUpdateCell(row.id, dateProp.id, {start: timelineDate(day)})
                }}>
                {bar && from !== undefined && to !== undefined && start !== undefined && end !== undefined &&
                  <div data-timeline-row={row.id} data-record-navigation-id={showTaskList ? undefined : row.id} style={{left: bar.left, width: bar.width}}
                    data-conditional-color={conditionalColors?.get(row.id)?.record}
                    data-timeline-clipped-start={bar.clippedStart || undefined} data-timeline-clipped-end={bar.clippedEnd || undefined}
                    data-timeline-shifted-preview={shifted ? '' : undefined}
                    data-timeline-link-target={target} data-timeline-link-source={source || undefined}
                    className="group/bar absolute z-20 flex h-[26px] min-w-0 cursor-grab items-center rounded-md border border-[var(--accent-blue)]/40 bg-[var(--accent-blue)]/18 text-xs shadow-2xs hover:bg-[var(--accent-blue)]/28 active:cursor-grabbing data-[timeline-shifted-preview]:border-dashed data-[timeline-link-target=available]:ring-2 data-[timeline-link-target=available]:ring-[var(--accent-blue)] data-[timeline-link-target=cycle]:ring-2 data-[timeline-link-target=cycle]:ring-[var(--accent-red)]"
                    onMouseDown={event => { if (!requestsNewTab(event)) startDrag(event, row, 'move', start, end) }}
                    onDoubleClick={event => { event.stopPropagation(); onOpenRow(row.id, requestsNewTab(event)) }}>
                    {(editing || shifted) && <output data-timeline-preview="" className="pointer-events-none absolute bottom-full left-0 z-30 whitespace-nowrap rounded bg-[var(--bg-elevated)] px-1 text-[11px] shadow">
                      {timelineDate(from)} — {timelineDate(to)}
                    </output>}
                    <button type="button" className="min-w-0 flex-1 truncate px-2 text-left font-medium focus-visible:outline-[var(--accent-blue)]"
                      aria-label={`Open ${title || 'Untitled'}`} title={title || 'Untitled'}
                      onClick={event => {
                        if (event.detail === 0 || requestsNewTab(event)) onOpenRow(row.id, requestsNewTab(event))
                      }}>
                      {title || <span data-page-find-ignore="">Untitled</span>}
                    </button>
                    {dependencies && !showTaskList && bar.width >= 36 && dependencyButton(row, title, true)}
                    {dependencies && !(insideHandle && bar.width < 26) && <button type="button" data-timeline-link-handle
                      aria-label={'Link a task after ' + (title || 'Untitled')} aria-haspopup="dialog" aria-expanded={outgoingOpen}
                      title="Drag to link a following task, or click to search"
                      data-link-active={source || outgoingOpen || undefined}
                      className={'pointer-events-none absolute top-1/2 grid size-4 -translate-y-1/2 touch-none cursor-crosshair place-items-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] opacity-0 shadow-xs transition-opacity group-hover/bar:pointer-events-auto group-hover/bar:opacity-100 group-focus-within/bar:pointer-events-auto group-focus-within/bar:opacity-100 data-[link-active]:pointer-events-auto data-[link-active]:opacity-100 hover:border-[var(--accent-blue)] hover:text-[var(--accent-blue)] focus-visible:outline-[var(--accent-blue)] motion-reduce:transition-none ' +
                        (insideHandle ? 'right-2' : 'left-full')}
                      onPointerDown={event => {
                        if (saving.current || release.current || savingDependency.current) return
                        setLayoutError('')
                        dependencyDrag.begin(event, row, dependencies.config)
                      }}
                      onPointerMove={dependencyDrag.move}
                      onPointerUp={event => {
                        const result = dependencyDrag.finish(event)
                        if (result?.click) openSuccessors(row.id, event.currentTarget)
                        if (result?.target?.state === 'available') void connect(row.id, result.target.id)
                        if (result?.target?.state === 'cycle') setLayoutError('This link would create a circular task dependency')
                      }}
                      onPointerCancel={dependencyDrag.interrupt}
                      onLostPointerCapture={dependencyDrag.interrupt}
                      onMouseDown={event => event.stopPropagation()}
                      onDoubleClick={event => event.stopPropagation()}
                      onClick={event => {
                        event.stopPropagation()
                        if (event.detail === 0) openSuccessors(row.id, event.currentTarget)
                      }}><ArrowRight size={11} aria-hidden /></button>}
                    {(['start', 'end'] as const).map(edge => {
                      if (edge === 'start' ? bar.clippedStart : bar.clippedEnd) return null
                      return <button key={edge} type="button"
                        data-timeline-resize={edge === 'end' ? '' : undefined} data-timeline-resize-start={edge === 'start' ? '' : undefined}
                        aria-label={`Resize ${title || 'Untitled'} ${edge} date`} aria-keyshortcuts="ArrowLeft ArrowRight"
                        title={edge === 'start' ? 'Adjust start date' : 'Adjust end date'}
                        onMouseDown={event => startDrag(event, row, edge, start, end)}
                        onKeyDown={event => {
                          if (event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey ||
                              (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
                          event.preventDefault()
                          event.stopPropagation()
                          resizeWithKeys(row, edge, event.key === 'ArrowLeft' ? -1 : 1)
                        }}
                        className={`absolute inset-y-0 grid w-2 cursor-ew-resize place-items-center focus-visible:outline-[var(--accent-blue)] ${edge === 'start' ? 'left-0' : 'right-0'}`}>
                        <span aria-hidden className="h-3.5 w-0.5 rounded bg-[var(--accent-blue)]/65 opacity-0 group-hover/bar:opacity-100" />
                      </button>
                    })}
                  </div>}
              </div>
            })}
            <div className="h-[34px]" />
          </div>
        </div>
      </div>
      {dependencies && dependencyRow && dependencyPicker?.anchor.isConnected &&
        <TimelineDependencyPicker key={dependencyRow.id + dependencyPicker.direction} anchor={dependencyPicker.anchor}
          row={dependencyRow} direction={dependencyPicker.direction} controls={dependencies}
          onOpen={onOpenRow} onClose={restoreFocus => {
            setDependencyPicker(undefined)
            if (restoreFocus) dependencyPicker.anchor.focus({ preventScroll: true })
          }} />}
    </div>
  )
}
