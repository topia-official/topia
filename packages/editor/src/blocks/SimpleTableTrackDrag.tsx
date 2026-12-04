import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import type { SimpleTableTrackGroup } from '@topia/core/shared'
import type { TableAxis, TableTrack } from './SimpleTableTrackMenu.js'

export interface TableTrackMove extends TableTrack {
  target: string
  side: 'before' | 'after'
  version: number
}

export function adjacentTrackMove(track: TableTrack, direction: -1 | 1, ids: string[], groups: SimpleTableTrackGroup[], version: number): TableTrackMove | undefined {
  const index = ids.indexOf(track.id)
  const group = groups.findIndex(({ start, end }) => start <= index && index <= end)
  const target = group >= 0 ? groups[group + direction] : undefined
  return target && { ...track, target: ids[target.start], side: direction < 0 ? 'before' : 'after', version }
}

interface TrackDragPreview {
  track: TableTrack
  source: CSSProperties
  drop?: { move: TableTrackMove; position: CSSProperties }
}

interface TrackDragProps {
  root: RefObject<HTMLDivElement | null>
  table: RefObject<HTMLTableElement | null>
  scroll: RefObject<HTMLDivElement | null>
  ids: Record<TableAxis, string[]>
  groups: Record<TableAxis, SimpleTableTrackGroup[]>
  revision: number
  canMove: () => boolean
  onMove: (move: TableTrackMove) => void
}

function edgeScroll(pointer: number, from: number, to: number): number {
  const margin = 26
  if (pointer < from || pointer > to) return 0
  if (pointer < from + margin) return -Math.ceil((from + margin - pointer) / 3)
  if (pointer > to - margin) return Math.ceil((pointer - (to - margin)) / 3)
  return 0
}

export function useSimpleTableTrackDrag({ root, table, scroll, ids, groups, revision, canMove, onMove }: TrackDragProps) {
  const drag = useRef<AbortController | null>(null)
  const suppressClick = useRef(false)
  const [preview, setPreview] = useState<TrackDragPreview | null>(null)
  useEffect(() => () => drag.current?.abort(), [revision])

  function start(event: PointerEvent<HTMLButtonElement>, track: TableTrack) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    suppressClick.current = false
    const tableRoot = root.current, tableElement = table.current, scrollElement = scroll.current
    const tracks = ids[track.axis], bands = groups[track.axis]
    if (!tableRoot || !tableElement || !scrollElement || bands.length < 2 || !canMove()) return
    const owner = tableRoot, grid = tableElement, host = scrollElement
    const trackIndex = tracks.indexOf(track.id)
    const sourceIndex = bands.findIndex(({ start, end }) => start <= trackIndex && trackIndex <= end)
    if (sourceIndex < 0) return
    const source = bands[sourceIndex]
    const byRow = track.axis === 'row'
    const elements = byRow ? Array.from(grid.rows) : Array.from(grid.querySelectorAll('col'))
    if (elements.length !== tracks.length) return
    const page = byRow ? owner.closest<HTMLElement>('.topia-scroller') : undefined
    const grip = event.currentTarget
    event.preventDefault()
    grip.focus({ preventScroll: true })
    grip.setPointerCapture(event.pointerId)
    const { pointerId, clientX, clientY } = event
    let x = clientX, y = clientY, frame = 0
    let started = false
    let move: TableTrackMove | undefined
    const gesture = new AbortController()
    drag.current = gesture
    const listener = { capture: true, signal: gesture.signal }
    gesture.signal.addEventListener('abort', () => {
      cancelAnimationFrame(frame)
      drag.current = null
      if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId)
      setPreview(null)
    }, { once: true })

    function sample() {
      if (!started) return
      const origin = owner.getBoundingClientRect(), rect = grid.getBoundingClientRect()
      const viewport = host.getBoundingClientRect()
      const left = Math.max(rect.left, viewport.left), right = Math.min(rect.right, viewport.left + host.clientWidth)
      const offset = byRow ? origin.top : origin.left
      const coordinate = byRow ? y : x
      const startRect = elements[source.start].getBoundingClientRect(), endRect = elements[source.end].getBoundingClientRect()
      const from = byRow ? startRect.top : Math.max(startRect.left, left)
      const to = byRow ? endRect.bottom : Math.min(endRect.right, right)
      const sourceStyle = byRow
        ? { left: left - origin.left, top: from - offset, width: Math.max(0, right - left), height: Math.max(0, to - from) }
        : { left: from - offset, top: rect.top - origin.top, width: Math.max(0, to - from), height: rect.height }
      move = undefined
      let position: CSSProperties | undefined
      if (x >= viewport.left - 24 && x <= viewport.right + 24 && y >= rect.top - 28 && y <= rect.bottom + 20) {
        let gap = tracks.length
        let target = tracks[bands[bands.length - 1].end]
        let side: TableTrackMove['side'] = 'after'
        let line = byRow ? rect.bottom : rect.right
        let start = 0, end = bands.length
        while (start < end) {
          const middle = (start + end) >>> 1
          const band = bands[middle]
          const first = elements[band.start].getBoundingClientRect(), last = elements[band.end].getBoundingClientRect()
          const center = byRow ? (first.top + last.bottom) / 2 : (first.left + last.right) / 2
          if (coordinate < center) end = middle
          else start = middle + 1
        }
        if (start < bands.length) {
          const band = bands[start]
          const bounds = elements[band.start].getBoundingClientRect()
          gap = band.start
          target = tracks[band.start]
          side = 'before'
          line = byRow ? bounds.top : bounds.left
        }
        if (gap < source.start || gap > source.end + 1) {
          move = { ...track, target, side, version: revision }
          position = byRow
            ? { top: line - offset, left: left - origin.left, width: Math.max(0, right - left), height: 2 }
            : { left: Math.max(left, Math.min(right, line)) - offset, top: rect.top - origin.top, width: 2, height: rect.height }
        }
      }
      const drop = move && position ? { move, position } : undefined
      setPreview(previous => {
        const samePosition = (a: CSSProperties | undefined, b: CSSProperties | undefined) =>
          a?.top === b?.top && a?.left === b?.left && a?.width === b?.width && a?.height === b?.height
        return previous && previous.drop?.move.target === drop?.move.target && previous.drop?.move.side === drop?.move.side &&
          samePosition(previous.source, sourceStyle) && samePosition(previous.drop?.position, drop?.position)
          ? previous : { track, source: sourceStyle, drop }
      })
    }

    function autoScroll() {
      frame = 0
      if (!started || gesture.signal.aborted) return
      const target = byRow ? page : host
      if (!target) return
      const bounds = target.getBoundingClientRect()
      const amount = byRow ? edgeScroll(y, bounds.top, bounds.bottom) : edgeScroll(x, bounds.left, bounds.right)
      if (!amount) return
      const previous = byRow ? target.scrollTop : target.scrollLeft
      if (byRow) target.scrollTop += amount
      else target.scrollLeft += amount
      if ((byRow ? target.scrollTop : target.scrollLeft) === previous) return
      sample()
      frame = requestAnimationFrame(autoScroll)
    }

    function trackPointer(pointer: globalThis.PointerEvent) {
      x = pointer.clientX
      y = pointer.clientY
      started ||= Math.hypot(x - clientX, y - clientY) >= 5
      if (!started) return
      suppressClick.current = true
      pointer.preventDefault()
      sample()
    }

    window.addEventListener('pointermove', pointer => {
      if (pointer.pointerId !== pointerId) return
      trackPointer(pointer)
      if (started && !frame) frame = requestAnimationFrame(autoScroll)
    }, listener)
    window.addEventListener('pointerup', pointer => {
      if (pointer.pointerId !== pointerId) return
      trackPointer(pointer)
      gesture.abort()
      if (move) onMove(move)
    }, listener)
    window.addEventListener('pointercancel', pointer => { if (pointer.pointerId === pointerId) gesture.abort() }, listener)
    window.addEventListener('scroll', sample, listener)
    window.addEventListener('blur', () => gesture.abort(), { signal: gesture.signal })
    window.addEventListener('keydown', key => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      suppressClick.current = true
      gesture.abort()
    }, listener)
  }

  return { start, preview, suppressClick, cancel: () => drag.current?.abort() }
}

export function SimpleTableTrackDragGuide({ preview }: { preview: TrackDragPreview }) {
  return <div aria-hidden="true" data-table-track-drag={preview.track.axis} className="pointer-events-none absolute inset-0 z-20">
    <div style={preview.source} className="absolute rounded-sm bg-[var(--accent-blue)]/13" />
    {preview.drop && <div data-table-track-drop="" data-target={preview.drop.move.target} data-side={preview.drop.move.side}
      style={preview.drop.position} className="absolute rounded-full bg-[var(--accent-blue)]" />}
  </div>
}
