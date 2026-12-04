import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { MoveDiagonal2 } from 'lucide-react'
import { MAX_SIMPLE_TABLE_GROWTH } from '@topia/core/shared'

const NEW_ROW_HEIGHT = 33

interface GridGeometry {
  rowEdges: number[]
  columnEdges: number[]
  width: number
  height: number
  version: number
}

export interface TableResizePreview {
  geometry: GridGeometry
  rows: number
  columns: number
  width: number
  height: number
  scrollRoom: number
}

function countAt(edges: number[], delta: number, spacing: number): number {
  if (delta >= 0) return Math.max(1, edges.length + Math.min(MAX_SIMPLE_TABLE_GROWTH, Math.round(delta / spacing)))
  const position = (edges.at(-1) ?? 0) + delta
  let count = edges.length
  while (count > 1 && position < (edges[count - 1] + edges[count - 2]) / 2) count--
  return Math.max(1, count)
}

function edgeAt(edges: number[], count: number, spacing: number): number {
  return edges[count - 1] ?? (edges.at(-1) ?? 0) + (count - edges.length) * spacing
}

interface ResizeHandleProps {
  table: RefObject<HTMLTableElement | null>
  scroll: RefObject<HTMLDivElement | null>
  version: number
  defaultColumnWidth: number
  railWidth: number
  preview: TableResizePreview | null
  canResize: () => boolean
  onPreview: (preview: TableResizePreview | null) => void
  onApply: (preview: TableResizePreview) => void
}

export function TableResizeHandle({ table, scroll, version, defaultColumnWidth, railWidth, preview, canResize,
  onPreview, onApply }: ResizeHandleProps) {
  const drag = useRef<AbortController | null>(null)
  useEffect(() => () => drag.current?.abort(), [])
  useEffect(() => {
    if (preview && preview.geometry.version !== version) {
      drag.current?.abort()
      onPreview(null)
    }
  }, [preview, version, onPreview])

  function measure(): GridGeometry | undefined {
    const element = table.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    return {
      rowEdges: Array.from(element.rows, row => row.getBoundingClientRect().bottom - rect.top),
      columnEdges: Array.from(element.querySelectorAll('col'), col => col.getBoundingClientRect().right - rect.left),
      width: rect.width, height: rect.height, version
    }
  }

  function previewSize(geometry: GridGeometry, rows: number, columns: number, scrollRoom = 0): TableResizePreview {
    return { geometry, rows, columns, scrollRoom,
      width: columns === geometry.columnEdges.length ? geometry.width : edgeAt(geometry.columnEdges, columns, defaultColumnWidth),
      height: rows === geometry.rowEdges.length ? geometry.height : edgeAt(geometry.rowEdges, rows, NEW_ROW_HEIGHT) }
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || drag.current || !canResize()) return
    const measured = measure()
    const scroller = scroll.current
    const tableElement = table.current
    if (!measured || !scroller || !tableElement) return
    const geometry = measured, host = scroller, element = tableElement
    event.preventDefault()
    const grip = event.currentTarget
    grip.focus({ preventScroll: true })
    const { clientX, clientY, pointerId } = event
    const origin = element.getBoundingClientRect()
    let x = clientX, y = clientY, direction = 0
    let started = false
    let frame = 0
    let next = previewSize(geometry, geometry.rowEdges.length, geometry.columnEdges.length)
    const gesture = new AbortController()
    drag.current = gesture
    const listener = { signal: gesture.signal, capture: true }
    gesture.signal.addEventListener('abort', () => {
      cancelAnimationFrame(frame)
      drag.current = null
      if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId)
      onPreview(null)
    }, { once: true })

    function update() {
      if (!started) return
      const now = element.getBoundingClientRect()
      const dx = x - clientX + origin.left - now.left
      const dy = y - clientY + origin.top - now.top
      const bounds = host.getBoundingClientRect()
      const canGrow = direction > 0 && x > bounds.right - 22
      const rows = countAt(geometry.rowEdges, dy, NEW_ROW_HEIGHT)
      const columns = countAt(geometry.columnEdges, dx, defaultColumnWidth)
      const runway = canGrow && columns < geometry.columnEdges.length + MAX_SIMPLE_TABLE_GROWTH ? defaultColumnWidth : 0
      const size = previewSize(geometry, rows, columns, runway)
      if (next.rows !== size.rows || next.columns !== size.columns || next.scrollRoom !== size.scrollRoom) {
        next = size
        onPreview(next)
      }
    }

    function autoScroll() {
      frame = 0
      if (gesture.signal.aborted || !started) return
      const bounds = host.getBoundingClientRect()
      if (direction > 0 && x > bounds.right - 22 && next.scrollRoom) host.scrollLeft += 8
      else if (direction < 0 && x < bounds.left + 22 && host.scrollLeft > 0) host.scrollLeft -= 8
      else return
      update()
      frame = requestAnimationFrame(autoScroll)
    }

    function track(move: globalThis.PointerEvent) {
      if (x !== move.clientX) direction = Math.sign(move.clientX - x)
      x = move.clientX
      y = move.clientY
      started ||= Math.hypot(x - clientX, y - clientY) >= 4
      update()
    }

    window.addEventListener('pointermove', move => {
      if (move.pointerId !== pointerId) return
      track(move)
      if (started && !frame) frame = requestAnimationFrame(autoScroll)
    }, listener)
    window.addEventListener('pointerup', end => {
      if (end.pointerId !== pointerId) return
      track(end)
      gesture.abort()
      if (started) onApply(next)
    }, listener)
    window.addEventListener('pointercancel', end => { if (end.pointerId === pointerId) gesture.abort() }, listener)
    window.addEventListener('scroll', update, listener)
    window.addEventListener('blur', () => gesture.abort(), { signal: gesture.signal })
    window.addEventListener('keydown', key => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      gesture.abort()
    }, listener)
    grip.setPointerCapture(pointerId)
  }

  function adjust(event: KeyboardEvent<HTMLButtonElement>) {
    if (drag.current || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing || !canResize()) return
    if (event.key === 'Escape' && preview) {
      event.preventDefault()
      event.stopPropagation()
      onPreview(null)
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && preview) {
      event.preventDefault()
      event.stopPropagation()
      onPreview(null)
      onApply(preview)
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    const geometry = preview?.geometry ?? measure()
    if (!geometry) return
    let rows = preview?.rows ?? geometry.rowEdges.length
    let columns = preview?.columns ?? geometry.columnEdges.length
    if (event.key === 'ArrowUp') rows--
    if (event.key === 'ArrowDown') rows++
    if (event.key === 'ArrowLeft') columns--
    if (event.key === 'ArrowRight') columns++
    rows = Math.max(1, Math.min(geometry.rowEdges.length + MAX_SIMPLE_TABLE_GROWTH, rows))
    columns = Math.max(1, Math.min(geometry.columnEdges.length + MAX_SIMPLE_TABLE_GROWTH, columns))
    event.preventDefault()
    event.stopPropagation()
    onPreview(previewSize(geometry, rows, columns))
  }

  return <><button type="button" data-table-resize-corner="" aria-label="Resize table dimensions"
    title="Drag to resize rows and columns. Use arrow keys and Enter to apply."
    style={{ width: railWidth, height: railWidth }}
    className="absolute right-0 bottom-0 z-10 grid touch-none cursor-nwse-resize place-items-center rounded-sm text-[var(--text-muted)] opacity-0 transition-opacity group-hover/table:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--accent-blue)] focus-visible:opacity-100 focus-visible:outline-[var(--accent-blue)] motion-reduce:transition-none"
    onPointerDown={start} onLostPointerCapture={() => drag.current?.abort()} onKeyDown={adjust}
    onBlur={() => { if (!drag.current && preview) onPreview(null) }}>
    <MoveDiagonal2 size={13} aria-hidden />
  </button><span role="status" className="sr-only">{preview ? `${preview.rows} rows, ${preview.columns} columns` : ''}</span></>
}

export function TableResizeGuide({ preview }: { preview: TableResizePreview }) {
  const { width, height, geometry } = preview
  return <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
      {width !== geometry.width && <div style={{ left: Math.min(width, geometry.width), width: Math.abs(width - geometry.width), height: width > geometry.width ? height : geometry.height }}
        className={width > geometry.width ? 'absolute top-0 bg-[var(--accent-blue)]/8' : 'absolute top-0 bg-[var(--accent-red)]/14'} />}
      {height !== geometry.height && <div style={{ top: Math.min(height, geometry.height), width: Math.min(width, geometry.width), height: Math.abs(height - geometry.height) }}
        className={height > geometry.height ? 'absolute left-0 bg-[var(--accent-blue)]/8' : 'absolute left-0 bg-[var(--accent-red)]/14'} />}
      <div data-table-resize-preview="" data-rows={preview.rows} data-columns={preview.columns} style={{ width, height }}
        className="absolute top-0 left-0 border-2 border-[var(--accent-blue)]">
        <span className="absolute right-1 bottom-1 rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-xs whitespace-nowrap tabular-nums text-[var(--text-primary)] shadow-sm">
          {preview.rows} × {preview.columns}
        </span>
      </div>
    </div>
}
