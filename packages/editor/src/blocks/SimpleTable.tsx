import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Ellipsis, Plus } from 'lucide-react'
import { richTextToPlainText, simpleTableAnchors, simpleTableCell, simpleTableCellColors, simpleTableColumns,
  simpleTableGrid, simpleTableTrackGroups, tableRectsIntersect, type BlockRecord, type RichText, type SimpleTableCellColors,
  type SimpleTableCellEdit, type SimpleTableColor, type SimpleTableRect } from '@topia/core/shared'
import type { BlockEditorActions } from '../BlockEditor.js'
import { SIMPLE_TABLE_TEXT, SimpleTableText, focusSimpleTableTextEnd, simpleTableText } from './SimpleTableText.js'
import { SimpleTableCellMenu } from './SimpleTableCellMenu.js'
import { SimpleTableTrackHandles, SimpleTableTrackMenu, type TableAxis, type TableTrack, type TrackEdit } from './SimpleTableTrackMenu.js'
import { adjacentTrackMove, type TableTrackMove } from './SimpleTableTrackDrag.js'
import { TableResizeGuide, TableResizeHandle, type TableResizePreview } from './SimpleTableResize.js'

type TableActions = Pick<BlockEditorActions, 'createBlock' | 'editSimpleTable' | 'updateBlockProperties' | 'updateBlockFormat' | 'convertSimpleTableToDatabase' | 'onNotify' | 'onUndo' | 'onRedo' | 'onNavigatePage' | 'resolveWorkspaceLink' | 'onOpenWorkspaceLink' | 'onOpenExternalLink'>
type CellAddress = { row: string; column: string }
type SelectionRange = { anchor: CellAddress; head: CellAddress }
type TrackContext = TableTrack & { anchor: () => DOMRect; version: number; trigger: HTMLButtonElement; cellMenu?: DOMRect }

const MIN_COLUMN_WIDTH = 64
const DEFAULT_COLUMN_WIDTH = 160
const RAIL_WIDTH = 20
const SCROLLBAR_CLEARANCE = 16

function columnWidths(columns: string[], format: BlockRecord['format'], available: number): number[] {
  const saved = format.table_block_column_widths as Record<string, unknown> | undefined
  const widths = columns.map(id => {
    const value = saved?.[id]
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(MIN_COLUMN_WIDTH, value) : DEFAULT_COLUMN_WIDTH
  })
  if (!format.table_block_fit_to_page || available <= 0) return widths
  // Keep narrow cells readable and distribute the remaining space by weight.
  const flexible = widths.map(width => width - MIN_COLUMN_WIDTH)
  const weight = flexible.reduce((total, width) => total + width, 0)
  const space = Math.max(0, available - columns.length * MIN_COLUMN_WIDTH)
  return flexible.map(width => MIN_COLUMN_WIDTH + space * (weight ? width / weight : 1 / columns.length))
}

function selectionRect(grid: ReturnType<typeof simpleTableGrid>, selection: SelectionRange): SimpleTableRect | undefined {
  const r1 = grid.rowIds.indexOf(selection.anchor.row), r2 = grid.rowIds.indexOf(selection.head.row)
  const c1 = grid.columns.indexOf(selection.anchor.column), c2 = grid.columns.indexOf(selection.head.column)
  if (Math.min(r1, r2, c1, c2) < 0) return
  let rect = { top: Math.min(r1, r2), left: Math.min(c1, c2), bottom: Math.max(r1, r2), right: Math.max(c1, c2) }
  const pending = new Set(grid.spans)
  // A selection that touches part of a merged cell includes its whole footprint.
  for (let expanded = true; expanded;) {
    expanded = false
    for (const span of pending) {
      if (!tableRectsIntersect(span, rect)) continue
      pending.delete(span)
      rect = { top: Math.min(rect.top, span.top), left: Math.min(rect.left, span.left),
        bottom: Math.max(rect.bottom, span.bottom), right: Math.max(rect.right, span.right) }
      expanded = true
    }
  }
  return rect
}

function cellAddress(element: Element | null, table: HTMLTableElement): CellAddress | undefined {
  const cell = element?.closest<HTMLElement>('[data-table-column]')
  const row = cell?.closest<HTMLElement>('[data-table-row]')
  if (row?.closest('table') === table && row.dataset.tableRow && cell?.dataset.tableColumn) {
    return { row: row.dataset.tableRow, column: cell.dataset.tableColumn }
  }
}

function cellSelector(address: CellAddress) {
  return '[data-table-row="' + CSS.escape(address.row) + '"] [data-table-column="' + CSS.escape(address.column) + '"]'
}

function SimpleTableInner({ block, blocks, actions, readOnly, consumePlainPaste }: {
  block: BlockRecord
  blocks: Record<string, BlockRecord>
  actions: TableActions
  consumePlainPaste: (target: EventTarget | null) => boolean
  readOnly?: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const options = useRef<HTMLDetailsElement>(null)
  const [selection, setSelection] = useState<CellAddress>({ row: '', column: '' })
  const [range, setRange] = useState<SelectionRange | null>(null)
  const [context, setContext] = useState<DOMRect | null>(null)
  const [trackContext, setTrackContext] = useState<TrackContext | null>(null)
  const [pending, setPending] = useState<(CellAddress & { version?: number; selectTrack?: TableAxis }) | null>(null)
  const busy = useRef(false)
  const saves = useRef(new Set<Promise<BlockRecord>>())
  const rows = block.content.map(id => blocks[id]).filter(row => row?.alive && row.type === 'table_row')
  const grid = simpleTableGrid(block, rows)
  const { columns, rowIds, spanAt } = grid
  const tracks = { row: rowIds, column: columns }
  const trackGroups = { row: simpleTableTrackGroups(grid, 'row'), column: simpleTableTrackGroups(grid, 'column') }
  const rowIndex = Math.max(0, rows.findIndex(r => r.id === selection.row))
  const colIndex = Math.max(0, columns.indexOf(selection.column))
  const headerRow = block.format.table_block_header_row === true
  const headerColumn = block.format.table_block_header_column === true
  const trackIndex = trackContext ? (trackContext.axis === 'row' ? rowIds : columns).indexOf(trackContext.id) : -1
  const selected = selectionRect(grid, range ?? { anchor: selection, head: selection })
  const merged = selected && grid.spans.find(span => span.top === selected.top && span.bottom === selected.bottom &&
    span.left === selected.left && span.right === selected.right)
  const editLabel = selected && (selected.top !== selected.bottom || selected.left !== selected.right)
    ? merged ? 'Unmerge cells' : 'Merge cells' : null
  const currentColors: Partial<Record<keyof SimpleTableCellColors, SimpleTableColor | null>> = {}
  if (context && selected) {
    const appearances = Array.from(simpleTableAnchors(grid, selected)).flatMap(([r, ids]) =>
      ids.map(id => simpleTableCellColors(rows[r], id)))
    for (const channel of ['text', 'background'] as const) {
      const first = appearances[0]?.[channel]
      if (appearances.every(color => color[channel] === first)) currentColors[channel] = first ?? null
    }
  }

  const fitToPage = Boolean(block.format.table_block_fit_to_page)
  const [containerWidth, setContainerWidth] = useState(0)
  useLayoutEffect(() => {
    if (!fitToPage) return
    const element = root.current!
    const observer = new ResizeObserver(([entry]) => setContainerWidth(Math.round(entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [fitToPage])
  const widths = columnWidths(columns, block.format, containerWidth - (readOnly ? 0 : RAIL_WIDTH))
  const [preview, setPreview] = useState<{ column: string; width: number } | null>(null)
  const [resizePreview, setResizePreview] = useState<TableResizePreview | null>(null)
  const [resizeScroll, setResizeScroll] = useState<{ left: number; version: number } | null>(null)
  const drag = useRef<AbortController | null>(null)
  const selecting = useRef<AbortController | null>(null)
  useEffect(() => () => { drag.current?.abort(); selecting.current?.abort() }, [])

  const displayed = widths.map((width, i) => preview?.column === columns[i] ? preview.width : width)
  const tableWidth = displayed.reduce((total, width) => total + width, 0)
  const rails = readOnly ? 0 : RAIL_WIDTH
  const tableExtent = Math.max(tableWidth, (resizePreview?.width ?? 0) + (resizePreview?.scrollRoom ?? 0)) + rails

  function commitWidth(index: number, width: number) {
    if (Math.abs(width - widths[index]) < 0.5) return
    // Leaving fitted layout freezes its rendered widths so adjacent columns stay put.
    const saved = Object.fromEntries(columns.map((id, i) => [id, i === index ? width : widths[i]]))
    void mutate(async () => {
      await actions.updateBlockFormat(block.id, { table_block_column_widths: saved, table_block_fit_to_page: false })
    })
  }

  function startResize(event: ReactPointerEvent<HTMLDivElement>, index: number) {
    if (event.button !== 0 || drag.current || resizePreview || busy.current || readOnly) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    const { clientX: startX, pointerId } = event
    const startWidth = widths[index]
    const column = columns[index]
    const widthAt = (clientX: number) => Math.max(MIN_COLUMN_WIDTH, startWidth + clientX - startX)
    const gesture = new AbortController()
    drag.current = gesture
    const listener = { signal: gesture.signal, capture: true }
    function finish() {
      gesture.abort()
      drag.current = null
      setPreview(null)
    }
    // Electron can target a cell after the pointer leaves the 6px separator.
    // Keep tracking this pointer across the renderer until release or cancellation.
    window.addEventListener('pointermove', e => {
      if (e.pointerId === pointerId) setPreview({ column, width: widthAt(e.clientX) })
    }, listener)
    window.addEventListener('pointerup', e => {
      if (e.pointerId !== pointerId) return
      finish()
      commitWidth(index, widthAt(e.clientX))
    }, listener)
    window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) finish() }, listener)
    window.addEventListener('blur', finish, { signal: gesture.signal })
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish()
      }
    }, listener)
    event.currentTarget.setPointerCapture(pointerId)
  }

  useLayoutEffect(() => {
    if (!pending || (pending.version !== undefined && block.version < pending.version)) return
    let r = rowIds.indexOf(pending.row), c = columns.indexOf(pending.column)
    if (r < 0 || c < 0) return
    const visible = (row: number, column: number) => {
      const coverage = spanAt(row, column)
      return !coverage || (coverage.top === row && coverage.left === column)
    }
    if (!visible(r, c) && pending.selectTrack) {
      if (pending.selectTrack === 'row') {
        const next = columns.findIndex((_, column) => visible(r, column))
        if (next >= 0) c = next
      } else {
        const next = rowIds.findIndex((_, row) => visible(row, c))
        if (next >= 0) r = next
      }
    }
    const span = spanAt(r, c)
    const address = { row: rowIds[span?.top ?? r], column: columns[span?.left ?? c] }
    const cell = table.current?.querySelector<HTMLElement>(cellSelector(address) + ' ' + SIMPLE_TABLE_TEXT)
    if (!cell) return
    if (pending.selectTrack) {
      selectCells(address, address)
      cell.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    } else if (readOnly) cell.focus()
    else focusSimpleTableTextEnd(cell)
    setPending(null)
  }, [pending, block.version, rowIds, columns, spanAt, readOnly])

  useLayoutEffect(() => {
    if (!resizeScroll || block.version < resizeScroll.version || !scroll.current) return
    scroll.current.scrollLeft = resizeScroll.left
    setResizeScroll(null)
  }, [resizeScroll, block.version])

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const menu = options.current
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [])

  async function mutate(action: () => Promise<void>) {
    if (busy.current || readOnly) return
    busy.current = true
    if (options.current) options.current.open = false
    try { await action() } catch (error) { actions.onNotify?.(String(error)) }
    finally { busy.current = false }
  }

  async function flushCells() {
    table.current?.querySelectorAll(SIMPLE_TABLE_TEXT).forEach(cell => cell.dispatchEvent(new Event('topia:flush-edit')))
    await Promise.all([...saves.current])
  }

  function resizeGrid(next: TableResizePreview) {
    const { geometry } = next
    if (next.rows === geometry.rowEdges.length && next.columns === geometry.columnEdges.length) return
    const left = scroll.current?.scrollLeft ?? 0
    void mutate(async () => {
      await flushCells()
      const fittedWidths = block.format.table_block_fit_to_page && next.columns !== geometry.columnEdges.length
        ? geometry.columnEdges.map((edge, i) => Math.max(MIN_COLUMN_WIDTH, edge - (geometry.columnEdges[i - 1] ?? 0))) : undefined
      const resized = await actions.editSimpleTable(block.id, { type: 'resize', expectedVersion: geometry.version,
        rows: next.rows, columns: next.columns, fittedWidths })
      if (left) setResizeScroll({ left, version: resized.version })
      setRange(null)
    })
  }

  async function saveCell(row: string, column: string, value: RichText) {
    const write = actions.updateBlockProperties(row, { [column]: value })
    saves.current.add(write)
    try { return await write }
    catch (error) { actions.onNotify?.(String(error)); return undefined }
    finally { saves.current.delete(write) }
  }

  function editCells(edit?: SimpleTableCellEdit) {
    if (!selected || (!edit && !editLabel)) return
    const activeRange = range ?? { anchor: selection, head: selection }
    setContext(null)
    void mutate(async () => {
      await flushCells()
      const rowIdsInRange = rowIds.slice(selected.top, selected.bottom + 1)
      const columnIds = columns.slice(selected.left, selected.right + 1)
      const target = { rowIds: rowIdsInRange, columnIds }
      if (edit) {
        await actions.editSimpleTable(block.id, { ...edit, range: target, expectedVersion: block.version })
        selectCells(activeRange.anchor, activeRange.head)
      } else {
        await actions.editSimpleTable(block.id, { type: merged ? 'unmerge' : 'merge', range: target })
        const anchor = { row: rowIdsInRange[0], column: columnIds[0] }
        selectCells(anchor, anchor)
      }
    })
  }

  function selectCells(anchor: CellAddress, head: CellAddress) {
    const active = document.activeElement
    const selection = table.current?.ownerDocument.getSelection()
    if (active?.matches(SIMPLE_TABLE_TEXT) && table.current?.contains(active) && selection?.rangeCount && active.contains(selection.focusNode)) {
      selection.collapseToEnd()
    }
    table.current?.focus({ preventScroll: true })
    setSelection(head)
    setRange({ anchor, head })
  }

  function openCellMenu(hit: CellAddress, rect: DOMRect) {
    if (readOnly || busy.current) return
    const r = rowIds.indexOf(hit.row), c = columns.indexOf(hit.column)
    if (!range || !selected || !tableRectsIntersect(selected, { top: r, bottom: r, left: c, right: c })) selectCells(hit, hit)
    setTrackContext(null)
    setContext(rect)
  }

  function openTrackMenu(track: TableTrack, trigger: HTMLButtonElement, cellMenu?: DOMRect) {
    if (readOnly || busy.current || resizePreview) return
    const rect = trigger.getBoundingClientRect()
    setContext(null)
    setTrackContext({ ...track, version: block.version, trigger, cellMenu,
      anchor: () => trigger.isConnected ? trigger.getBoundingClientRect() : rect })
  }

  function dismissTrackMenu(restore: boolean) {
    setTrackContext(null)
    if (!restore || !trackContext) return
    if (trackContext.cellMenu) setContext(trackContext.cellMenu)
    else if (trackContext.trigger.isConnected) trackContext.trigger.focus({ preventScroll: true })
    else table.current?.focus({ preventScroll: true })
  }

  function moveTrack(move: TableTrackMove, select: boolean) {
    if (select) dismissTrackMenu(false)
    void mutate(async () => {
      await flushCells()
      const changed = await actions.editSimpleTable(block.id, { type: 'moveTrack', axis: move.axis, id: move.id,
        target: move.target, side: move.side, expectedVersion: move.version })
      if (select && changed.version !== move.version) {
        const row = move.axis === 'row' ? move.id : rowIds[rowIndex]
        const column = move.axis === 'column' ? move.id : columns[colIndex]
        if (row && column) setPending({ row, column, version: changed.version, selectTrack: move.axis })
      }
    })
  }

  function changeTrack(track: TableTrack, edit: TrackEdit, select = true, expectedVersion = block.version) {
    const isRow = track.axis === 'row'
    const ids = isRow ? rowIds : columns
    const index = ids.indexOf(track.id)
    if (index < 0) return
    if (edit === 'moveEarlier' || edit === 'moveLater') {
      const move = adjacentTrackMove(track, edit === 'moveEarlier' ? -1 : 1, ids, trackGroups[track.axis], expectedVersion)
      if (move) moveTrack(move, select)
      return
    }
    if (select) dismissTrackMenu(false)
    void mutate(async () => {
      await flushCells()
      let changed: BlockRecord
      let id = track.id
      if (edit === 'header') {
        changed = await actions.editSimpleTable(block.id, { type: 'setHeader', id, axis: track.axis,
          enabled: !(isRow ? headerRow : headerColumn), expectedVersion })
      } else if (edit === 'delete') {
        changed = await actions.editSimpleTable(block.id, { type: isRow ? 'deleteRow' : 'deleteColumn', id, expectedVersion })
        id = ids[index + 1] ?? ids[index - 1]
      } else {
        changed = await actions.editSimpleTable(block.id, { type: isRow ? 'insertRow' : 'insertColumn', id, side: edit, expectedVersion })
        id = isRow ? changed.content.find(candidate => !block.content.includes(candidate)) ?? track.id
          : simpleTableColumns(changed, rows)[index + Number(edit === 'after')]
      }
      if (!select && edit === 'header') return
      setRange(null)
      const row = isRow ? id : rowIds[rowIndex]
      const column = isRow ? columns[colIndex] : id
      if (row && column) setPending({ row, column, version: changed.version, selectTrack: select ? track.axis : undefined })
    })
  }

  function startCellSelection(event: ReactPointerEvent<HTMLTableElement>) {
    if (readOnly || busy.current || !event.isPrimary) return
    const gridElement = event.currentTarget
    const target = event.target as Element
    if (target.closest('button, [data-editor-menu]')) return
    const anchor = cellAddress(target, gridElement)
    if (!anchor) return
    if (event.button === 2) {
      event.preventDefault()
      return
    }
    if (event.button !== 0 || event.altKey || event.metaKey || event.ctrlKey) return
    const previous = range?.anchor ?? selection
    if (event.shiftKey && previous.row && (previous.row !== anchor.row || previous.column !== anchor.column)) {
      event.preventDefault()
      selectCells(previous, anchor)
      return
    }
    setRange(null)
    // A row can be taller than this editor when a neighboring cell wraps.
    if (!target.closest(SIMPLE_TABLE_TEXT)) {
      event.preventDefault()
      focusSimpleTableTextEnd(target.closest('[data-table-column]')?.querySelector(SIMPLE_TABLE_TEXT) ?? null)
    }
    const { pointerId } = event
    const gesture = new AbortController()
    selecting.current?.abort()
    selecting.current = gesture
    let head = anchor
    const listener = { signal: gesture.signal, capture: true }
    window.addEventListener('pointermove', move => {
      if (move.pointerId !== pointerId) return
      const hit = document.elementsFromPoint(move.clientX, move.clientY).map(node => cellAddress(node, gridElement)).find(Boolean)
      if (!hit || (hit.row === head.row && hit.column === head.column)) return
      move.preventDefault()
      head = hit
      selectCells(anchor, head)
    }, listener)
    const stop = (end: PointerEvent) => { if (end.pointerId === pointerId) gesture.abort() }
    window.addEventListener('pointerup', stop, listener)
    window.addEventListener('pointercancel', stop, listener)
    window.addEventListener('blur', () => gesture.abort(), { signal: gesture.signal })
  }

  async function appendRow(column: string) {
    const row = await actions.createBlock({ parentId: block.id, type: 'table_row' })
    setPending({ row: row.id, column })
  }
  function navigate(event: globalThis.KeyboardEvent, editor: HTMLElement, r: number, c: number) {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    if (!readOnly && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
      event.preventDefault()
      event.stopPropagation()
      const cell = editor.closest('td, th')
      if (cell) openCellMenu({ row: rowIds[r], column: columns[c] }, cell.getBoundingClientRect())
      return
    }
    if (event.key === 'Escape' && !readOnly) {
      event.preventDefault()
      event.stopPropagation()
      const address = { row: rowIds[r], column: columns[c] }
      selectCells(address, address)
      return
    }
    const width = columns.length
    const span = spanAt(r, c)
    let next: number
    if (event.key === 'Tab') {
      const step = event.shiftKey ? -1 : 1
      next = r * width + (step > 0 ? span?.right ?? c : c) + step
      while (next >= 0 && next < rows.length * width) {
        const covered = spanAt(Math.floor(next / width), next % width)
        if (!covered || covered.top * width + covered.left === next) break
        next += step
      }
    } else if (event.key === 'Enter' && !event.shiftKey) next = ((span?.bottom ?? r) + 1) * width + c
    else return
    if (next < 0 || (readOnly && next >= rows.length * width)) return
    event.preventDefault()
    event.stopPropagation()
    const column = columns[next % columns.length]
    const row = rows[Math.floor(next / columns.length)]
    if (row) setPending({ row: row.id, column })
    else void mutate(() => appendRow(column))
  }

  function navigateSelection(event: KeyboardEvent<HTMLTableElement>) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.altKey || event.metaKey || event.ctrlKey || !range) return
    const r = rowIds.indexOf(range.head.row), c = columns.indexOf(range.head.column)
    if (r < 0 || c < 0) return
    const span = spanAt(r, c)
    let nextRow = r, nextColumn = c
    switch (event.key) {
      case 'ArrowLeft': nextColumn = (span?.left ?? c) - 1; break
      case 'ArrowRight': nextColumn = (span?.right ?? c) + 1; break
      case 'ArrowUp': nextRow = (span?.top ?? r) - 1; break
      case 'ArrowDown': nextRow = (span?.bottom ?? r) + 1; break
      case 'Enter': case 'F2': setPending(range.head); break
      case 'Escape': setRange(null); break
      case 'Backspace': case 'Delete': editCells({ type: 'clearCells' }); break
      case 'F10': case 'ContextMenu': {
        if (event.key === 'F10' && !event.shiftKey) return
        const cell = table.current?.querySelector(cellSelector(range.head))
        if (cell) openCellMenu(range.head, cell.getBoundingClientRect())
        break
      }
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    if ((nextRow === r && nextColumn === c) || !rowIds[nextRow] || !columns[nextColumn]) return
    const destination = spanAt(nextRow, nextColumn)
    const head = { row: rowIds[destination?.top ?? nextRow], column: columns[destination?.left ?? nextColumn] }
    selectCells(event.shiftKey ? range.anchor : head, head)
    table.current?.querySelector(cellSelector(head))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const control = 'flex items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
  const option = 'flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40'
  const rail = control + ' touch-manipulation text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none'
  return <div ref={root} data-simple-table="" className="group/table relative my-2 w-full min-w-0 max-w-full"
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
        setRange(null)
        setContext(null)
        setTrackContext(null)
      }
    }}>
    {!readOnly && <div className="pointer-events-none relative z-30 flex justify-end text-xs opacity-0 transition-opacity group-focus-within/table:opacity-100 group-hover/table:opacity-100" style={{ width: tableWidth, maxWidth: '100%' }}>
      <details ref={options} className="pointer-events-auto" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}
        onKeyDown={e => { if (e.key === 'Escape' && options.current?.open) {
          e.preventDefault(); e.stopPropagation(); options.current.open = false; options.current.querySelector('summary')?.focus()
        } }}>
        <summary aria-label="Table options" title="Table options" className={control + ' h-6 w-7 cursor-pointer list-none'}><Ellipsis size={16}/></summary>
        <div className="absolute right-0 z-30 min-w-40 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1 text-[13px] shadow-lg">
          {editLabel && <button type="button" className={option} onClick={() => editCells()}>{editLabel}</button>}
          <button className={option} onClick={() => void mutate(async () => {
            if (!block.format.table_block_fit_to_page) await actions.updateBlockFormat(block.id, { table_block_fit_to_page: true })
          })}>Fit to page width</button>
          {([['row', rowIds[0], headerRow], ['column', columns[0], headerColumn]] as const).map(([axis, id, checked]) =>
            <button key={axis} disabled={!id} aria-pressed={checked} className={option} onClick={() => changeTrack({ axis, id }, 'header', false)}>Header {axis}<span className="ml-auto">{checked && '✓'}</span></button>)}
          <button className={option} type="button" onClick={() => void mutate(async () => {
            await actions.convertSimpleTableToDatabase(block.id)
          })}>Turn into database</button>
          <button className={option} disabled={rows.length < 2} onClick={() => changeTrack({ axis: 'row', id: rowIds[rowIndex] }, 'delete', false)}>Delete row</button>
          <button className={option} disabled={columns.length < 2} onClick={() => changeTrack({ axis: 'column', id: columns[colIndex] }, 'delete', false)}>Delete column</button>
        </div>
      </details>
    </div>}
    {/* Native overlay scrollbars need a gutter below the row and resize handles. */}
    <div ref={scroll} data-table-scroll="" className="max-w-full overflow-x-auto"
      style={{ paddingBottom: readOnly ? undefined : `calc(max(0, sign(${tableExtent}px - 100%)) * ${SCROLLBAR_CLEARANCE}px)` }}>
      <div className="relative" style={{
        width: tableExtent,
        minHeight: resizePreview ? resizePreview.height + rails : undefined
      }}>
      <div className="relative" style={{ width: tableWidth + rails, paddingBottom: rails }}>
      <div className="relative" style={{ width: tableWidth }}>
      <table ref={table} tabIndex={-1} style={{ width: '100%', tableLayout: 'fixed' }}
        className="border-collapse text-left text-[var(--text-primary)] outline-none"
        onPointerDown={startCellSelection} onKeyDown={navigateSelection}
        onContextMenu={event => {
          if (readOnly || busy.current || (event.target as Element).closest('[data-editor-menu]')) return
          const hit = cellAddress(event.target as Element, event.currentTarget)
          if (!hit) return
          event.preventDefault()
          openCellMenu(hit, new DOMRect(event.clientX, event.clientY, 0, 0))
        }}
        onCopy={event => {
          if (event.target !== event.currentTarget || !range || !selected) return
          const quote = (text: string) => /[\t\r\n"]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
          const values = rows.slice(selected.top, selected.bottom + 1).map((row, offset) => {
            const cells = event.currentTarget.tBodies[0]?.rows[selected.top + offset]?.cells
            const live = new Map(Array.from(cells ?? [], cell => [cell.dataset.tableColumn, simpleTableText(cell.querySelector(SIMPLE_TABLE_TEXT))]))
            return columns.slice(selected.left, selected.right + 1).map(column =>
              quote(live.get(column) ?? richTextToPlainText(simpleTableCell(row, column)))).join('\t')
          })
          event.clipboardData.setData('text/plain', values.join('\n'))
          event.preventDefault()
          event.stopPropagation()
        }}>
        <colgroup>{columns.map((id, i) => <col key={id} style={{ width: displayed[i] }} />)}</colgroup>
        <tbody>
        {rows.map((row, r) => <tr key={row.id} data-table-row={row.id} className="h-8">
          {columns.map((column, c) => {
            const span = spanAt(r, c)
            if (span && (span.top !== r || span.left !== c)) return null
            const heading = (headerRow && r === 0) || (headerColumn && c === 0)
            const Cell = heading ? 'th' : 'td'
            const highlighted = trackContext && trackIndex >= 0
              ? trackContext.axis === 'row' ? r <= trackIndex && trackIndex <= (span?.bottom ?? r)
                : c <= trackIndex && trackIndex <= (span?.right ?? c)
              : range && selected && tableRectsIntersect(selected, span ?? { top: r, bottom: r, left: c, right: c })
            const colors = simpleTableCellColors(row, column)
            const textClass = colors.text ? `ln-color-${colors.text}` : ''
            const backgroundClass = colors.background ? `ln-color-${colors.background}_background` : heading ? 'bg-[var(--bg-hover)]' : ''
            return <Cell key={column} scope={heading ? (headerRow && r === 0 ? 'col' : 'row') : undefined}
              rowSpan={span ? span.bottom - r + 1 : undefined} colSpan={span ? span.right - c + 1 : undefined}
              data-table-column={column} data-table-cell-selected={highlighted ? '' : undefined}
              className={'group/cell relative border border-[var(--border-strong)] p-0 align-top focus-within:outline focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-[var(--accent-blue)] ' +
                (heading ? 'font-semibold ' : 'font-normal ') + textClass + ' ' + backgroundClass}>
              <SimpleTableText value={simpleTableCell(row, column)} version={row.version} label={'Row ' + (r + 1) + ', column ' + (c + 1)}
                alignment={block.format.table_block_column_alignments?.[column]}
                readOnly={readOnly} onFocus={() => { setSelection({ row: row.id, column }); setRange(null) }}
                navigate={(event, editor) => navigate(event, editor, r, c)} consumePlainPaste={consumePlainPaste}
                onUndo={actions.onUndo} onRedo={actions.onRedo} onNavigatePage={actions.onNavigatePage}
                resolveWorkspaceLink={actions.resolveWorkspaceLink} onOpenWorkspaceLink={actions.onOpenWorkspaceLink}
                onOpenExternalLink={actions.onOpenExternalLink}
                save={value => saveCell(row.id, column, value)} />
              {!readOnly && selection.row === row.id && selection.column === column && <button type="button" tabIndex={-1}
                aria-label="Cell options" title="Cell options" aria-haspopup="menu" data-table-cell-menu-trigger=""
                onPointerDown={event => { if (event.button === 0) event.preventDefault() }}
                onClick={event => openCellMenu({ row: row.id, column }, event.currentTarget.getBoundingClientRect())}
                className={'absolute top-1 right-1.5 grid size-4 place-items-center rounded bg-[var(--bg-canvas)] text-[var(--text-secondary)] shadow-sm hover:bg-[var(--bg-hover)] ' +
                  (highlighted ? '' : 'opacity-0 group-focus-within/cell:opacity-100 group-hover/cell:opacity-100')}>
                <Ellipsis size={13} aria-hidden />
              </button>}
            </Cell>
          })}
        </tr>)}
      </tbody></table>
      {!readOnly && <div className="pointer-events-none absolute inset-0 flex">
        {columns.map((column, i) => <div key={column} className="relative shrink-0" style={{ width: displayed[i] }}>
          <div role="separator" aria-orientation="vertical" aria-label={'Resize column ' + (i + 1)}
            aria-valuenow={Math.round(displayed[i])} aria-valuemin={MIN_COLUMN_WIDTH} tabIndex={0}
            className="pointer-events-auto absolute inset-y-0 right-0 z-10 w-[6px] cursor-col-resize touch-none select-none border-r-2 border-transparent hover:border-[var(--accent-blue)] focus-visible:border-[var(--accent-blue)]"
            onPointerDown={event => startResize(event, i)}
            onKeyDown={event => {
              if (drag.current || resizePreview || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
              commitWidth(i, Math.max(MIN_COLUMN_WIDTH, widths[i] + (event.key === 'ArrowLeft' ? -8 : 8)))
              event.preventDefault()
              event.stopPropagation()
            }}
          />
        </div>)}
      </div>}
      </div>
      {!readOnly && <>
      <button style={{ width: tableWidth, height: RAIL_WIDTH }} className={rail + ' absolute bottom-0 left-0'} aria-label="Add row" title="Add row" onClick={() => void mutate(() => appendRow(columns[colIndex]))}><Plus size={14}/></button>
      <button style={{ width: RAIL_WIDTH, bottom: RAIL_WIDTH }} className={rail + ' absolute right-0 top-0'} aria-label="Add column" title="Add column" onClick={() => void mutate(async () => {
        const column = 'col_' + crypto.randomUUID()
        await actions.updateBlockFormat(block.id, { table_block_column_order: [...columns, column] })
        if (rows[rowIndex]) setPending({ row: rows[rowIndex].id, column })
      })}><Plus size={14}/></button>
      <TableResizeHandle table={table} scroll={scroll} version={block.version} defaultColumnWidth={DEFAULT_COLUMN_WIDTH}
        railWidth={RAIL_WIDTH} preview={resizePreview} canResize={() => !drag.current && !busy.current}
        onPreview={setResizePreview} onApply={resizeGrid} />
      </>}
      </div>
      {!readOnly && resizePreview && <TableResizeGuide preview={resizePreview} />}
      </div>
    </div>
    {!readOnly && !resizePreview && <SimpleTableTrackHandles root={root} table={table} scroll={scroll} ids={tracks} groups={trackGroups}
      revision={block.version} selection={selection} active={trackContext ?? undefined} onOpen={openTrackMenu}
      canMove={() => !busy.current && !drag.current} onMove={move => moveTrack(move, false)} />}
    {!readOnly && trackContext && trackIndex >= 0 && <SimpleTableTrackMenu anchor={trackContext.anchor} axis={trackContext.axis} ordinal={trackIndex + 1}
      header={trackIndex === 0 ? trackContext.axis === 'row' ? headerRow : headerColumn : undefined}
      canDelete={(trackContext.axis === 'row' ? rowIds : columns).length > 1}
      canMoveEarlier={Boolean(adjacentTrackMove(trackContext, -1, tracks[trackContext.axis], trackGroups[trackContext.axis], block.version))}
      canMoveLater={Boolean(adjacentTrackMove(trackContext, 1, tracks[trackContext.axis], trackGroups[trackContext.axis], block.version))}
      onDismiss={dismissTrackMenu} onEdit={edit => changeTrack(trackContext, edit, true, trackContext.version)} />}
    {!readOnly && context && selected && <SimpleTableCellMenu rect={context} mergeLabel={editLabel} colors={currentColors}
      onTrack={(axis, trigger) => openTrackMenu({ axis, id: axis === 'row' ? selection.row : selection.column }, trigger, context)}
      onMerge={() => editCells()} onEdit={editCells}
      onClose={restore => { setContext(null); if (restore) table.current?.focus({ preventScroll: true }) }} />}
  </div>
}


export const SimpleTable = memo(SimpleTableInner, (prev, next) => {
  if (prev.block !== next.block || prev.readOnly !== next.readOnly) return false
  if (prev.block.content.length !== next.block.content.length) return false
  return prev.block.content.every((id) => prev.blocks[id] === next.blocks[id])
})
