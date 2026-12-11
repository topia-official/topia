import { activateOnApproach } from '../rich-text/deferred-editor.js'
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, GripHorizontal, GripVertical, Plus, Trash2 } from 'lucide-react'
import type { SimpleTableTrackGroup } from '@topia/core/shared'
import { moveMenuFocus, useMenuDismiss, useMenuPosition } from '../menus/menu-hooks.js'
import { adjacentTrackMove, SimpleTableTrackDragGuide, useSimpleTableTrackDrag, type TableTrackMove } from './SimpleTableTrackDrag.js'

export type TableAxis = 'row' | 'column'
export type TrackEdit = 'before' | 'after' | 'delete' | 'header' | 'moveEarlier' | 'moveLater'
export interface TableTrack {
  axis: TableAxis
  id: string
}

interface TrackBounds {
  id: string
  index: number
  from: number
  to: number
}

interface TableEdges {
  top: number
  rows: TrackBounds[]
  columns: TrackBounds[]
}

interface HandlesProps {
  root: RefObject<HTMLDivElement | null>
  table: RefObject<HTMLTableElement | null>
  scroll: RefObject<HTMLDivElement | null>
  ids: Record<TableAxis, string[]>
  groups: Record<TableAxis, SimpleTableTrackGroup[]>
  revision: number
  selection: Record<TableAxis, string>
  active?: TableTrack
  onOpen: (track: TableTrack, trigger: HTMLButtonElement) => void
  canMove: () => boolean
  onMove: (move: TableTrackMove) => void
}

export function SimpleTableTrackHandles(props: HandlesProps) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (props.root.current) return activateOnApproach(props.root.current, () => setReady(true))
  }, [props.root])
  return ready ? <MountedTrackHandles {...props} /> : null
}

function MountedTrackHandles({ root, table, scroll, ids, groups, revision, selection, active, onOpen, canMove, onMove }: HandlesProps) {
  const [edges, setEdges] = useState<TableEdges>()
  const [hovered, setHovered] = useState<Partial<Record<TableAxis, string>>>({})
  const { start, preview, suppressClick, cancel } = useSimpleTableTrackDrag({ root, table, scroll, ids, groups, revision, canMove, onMove })
  const columns = ids.column

  useEffect(() => {
    const tableRoot = root.current, tableElement = table.current, scrollElement = scroll.current
    if (!tableRoot || !tableElement || !scrollElement) return
    const owner = tableRoot, grid = tableElement, host = scrollElement
    function measureColumns(left: number) {
      const viewport = host.getBoundingClientRect()
      return Array.from(grid.querySelectorAll('col')).flatMap((col, index) => {
        const bounds = col.getBoundingClientRect()
        const from = Math.max(bounds.left, viewport.left), to = Math.min(bounds.right, viewport.left + host.clientWidth)
        return columns[index] && to - from >= 18 ? [{ id: columns[index], index, from: from - left, to: to - left }] : []
      })
    }
    function measure() {
      const bounds = owner.getBoundingClientRect()
      const gridTop = grid.getBoundingClientRect().top - bounds.top
      const rows = Array.from(grid.rows).flatMap((row, index) => {
        const id = row.dataset.tableRow
        if (!id) return []
        const { top, bottom } = row.getBoundingClientRect()
        return [{ id, index, from: top - bounds.top, to: bottom - bounds.top }]
      })
      setEdges({ top: gridTop, rows, columns: measureColumns(bounds.left) })
    }
    function scrollColumns() {
      const updated = measureColumns(owner.getBoundingClientRect().left)
      setEdges(before => before && { ...before, columns: updated })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    observer.observe(host)
    for (const row of grid.rows) observer.observe(row)
    host.addEventListener('scroll', scrollColumns, { passive: true })
    return () => { observer.disconnect(); host.removeEventListener('scroll', scrollColumns) }
  }, [root, table, scroll, revision, columns])

  useEffect(() => {
    const owner = root.current, grid = table.current
    if (!owner || !grid || !edges) return
    function enter(event: PointerEvent) {
      if (!(event.target instanceof Element) || !edges || !owner) return
      const handle = event.target.closest<HTMLElement>('[data-table-track-id]')
      if (handle) {
        const axis = handle.dataset.tableTrackAxis as TableAxis
        const id = handle.dataset.tableTrackId
        setHovered(before => before[axis] === id ? before : { ...before, [axis]: id })
        return
      }
      const bounds = owner.getBoundingClientRect()
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top
      const inside = grid?.contains(event.target)
      const row = inside && x <= (edges.columns[0]?.to ?? 0) ? edges.rows.find(track => y >= track.from && y < track.to)?.id : undefined
      const column = inside && y <= (edges.rows[0]?.to ?? 0) ? edges.columns.find(track => x >= track.from && x < track.to)?.id : undefined
      setHovered(before => before.row === row && before.column === column ? before : { row, column })
    }
    function leave() { setHovered({}) }
    owner.addEventListener('pointermove', enter, { passive: true })
    owner.addEventListener('pointerleave', leave)
    return () => { owner.removeEventListener('pointermove', enter); owner.removeEventListener('pointerleave', leave) }
  }, [root, table, edges])

  if (!edges) return null
  return <>
    {preview && <SimpleTableTrackDragGuide preview={preview} />}
    {(['row', 'column'] as const).flatMap(axis => (axis === 'row' ? edges.rows : edges.columns).map(track => {
      const isRow = axis === 'row'
      const center = (track.from + track.to) / 2
      const opened = active?.axis === axis && active.id === track.id
      const highlighted = opened || hovered[axis] === track.id || (preview?.track.axis === axis && preview.track.id === track.id)
      const tabVisible = highlighted || selection[axis] === track.id
      const label = `${isRow ? 'Row' : 'Column'} ${track.index + 1} options`
      const Icon = isRow ? GripVertical : GripHorizontal
      const address = { axis, id: track.id }
      return <button key={axis + ':' + track.id} type="button" aria-label={label} title={label + ' · Drag to move'}
        data-table-track-axis={axis} data-table-track-id={track.id} aria-haspopup="menu" aria-expanded={opened}
        tabIndex={tabVisible ? 0 : -1}
        style={{ top: isRow ? center : edges.top, left: isRow ? -18 : center }}
        onPointerDown={event => start(event, address)} onLostPointerCapture={cancel}
        onClick={event => {
          if (event.detail && suppressClick.current) return
          onOpen(address, event.currentTarget)
        }}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing || !canMove()) return
          const earlier = event.key === (isRow ? 'ArrowUp' : 'ArrowLeft')
          if (!earlier && event.key !== (isRow ? 'ArrowDown' : 'ArrowRight')) return
          event.preventDefault()
          event.stopPropagation()
          const move = adjacentTrackMove(address, earlier ? -1 : 1, ids[axis], groups[axis], revision)
          if (move) onMove(move)
        }}
        className={'absolute z-20 grid touch-none cursor-grab place-items-center rounded border border-transparent bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] active:cursor-grabbing focus-visible:outline-[var(--accent-blue)] transition-opacity motion-reduce:transition-none ' +
          (isRow ? 'h-6 w-[18px] -translate-y-1/2 ' : 'h-5 w-6 -translate-x-1/2 -translate-y-full ') +
          (highlighted ? 'opacity-100' : 'opacity-0 hover:opacity-100 focus:opacity-100 ' + (tabVisible ? 'group-focus-within/table:opacity-100' : ''))}>
        <Icon size={14} aria-hidden />
      </button>
    }))}
  </>
}

interface TrackMenuProps {
  anchor: () => DOMRect
  axis: TableAxis
  ordinal: number
  header?: boolean
  canDelete: boolean
  canMoveEarlier: boolean
  canMoveLater: boolean
  onDismiss: (restore: boolean) => void
  onEdit: (edit: TrackEdit) => void
}

export function SimpleTableTrackMenu({ anchor, axis, ordinal, header, canDelete, canMoveEarlier, canMoveLater, onDismiss, onEdit }: TrackMenuProps) {
  const isRow = axis === 'row'
  const panel = useMenuPosition<HTMLDivElement>(anchor, isRow ? 'right' : 'below', 260)
  useMenuDismiss(panel, reason => onDismiss(reason === 'escape'))
  useLayoutEffect(() => panel.current?.querySelector('button')?.focus({ preventScroll: true }), [panel])
  const item = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] leading-5 hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] focus-visible:outline-none disabled:opacity-45'
  const Earlier = isRow ? ArrowUp : ArrowLeft
  const Later = isRow ? ArrowDown : ArrowRight
  return <div ref={panel} role="menu" aria-label={`${isRow ? 'Row' : 'Column'} ${ordinal} options`}
    data-editor-menu="" data-table-track-menu={axis} onKeyDown={moveMenuFocus}
    className="topia-scroller fixed z-50 w-48 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-lg">
    {header !== undefined && <button type="button" role="menuitemcheckbox" aria-checked={header} className={item} onClick={() => onEdit('header')}>
      <span className="grid size-4 place-items-center">{header && <Check size={14} aria-hidden />}</span> Header {axis}
    </button>}
    <button type="button" role="menuitem" className={item} onClick={() => onEdit('before')}>
      <Plus size={14} aria-hidden /> {isRow ? 'Insert above' : 'Insert left'}
    </button>
    <button type="button" role="menuitem" className={item} onClick={() => onEdit('after')}>
      <Plus size={14} aria-hidden /> {isRow ? 'Insert below' : 'Insert right'}
    </button>
    <button type="button" role="menuitem" disabled={!canMoveEarlier} className={item} onClick={() => onEdit('moveEarlier')}>
      <Earlier size={14} aria-hidden /> {isRow ? 'Move up' : 'Move left'}
    </button>
    <button type="button" role="menuitem" disabled={!canMoveLater} className={item} onClick={() => onEdit('moveLater')}>
      <Later size={14} aria-hidden /> {isRow ? 'Move down' : 'Move right'}
    </button>
    <button type="button" role="menuitem" disabled={!canDelete} className={item + ' text-[var(--accent-red)]'} onClick={() => onEdit('delete')}>
      <Trash2 size={14} aria-hidden /> Delete {axis}
    </button>
  </div>
}
