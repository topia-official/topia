import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { taskDependencyIds, type BlockRecord, type DatabaseDependencies } from '@topia/core/shared'
import { dragEdgeSpeed, verticalScrollPane } from './table-scroll.js'

type Point = { x: number; y: number }
export type DependencyDropState = 'available' | 'linked' | 'cycle' | 'self'

export interface DependencyDragPreview {
  sourceId: string
  from: Point
  to: Point
  target?: { id: string; state: DependencyDropState }
}

interface Gesture {
  id: string
  handle: HTMLButtonElement
  pointer: number
  grid: HTMLDivElement
  scroller: HTMLDivElement
  page?: HTMLElement
  start: Point
  point: Point
  ancestors: Set<string>
  successors: Set<string>
  dragging: boolean
  frame: number
}

function ancestorsOf(id: string, rows: ReadonlyMap<string, BlockRecord>, property: string): Set<string> {
  const ancestors = new Set<string>()
  const pending = [id]
  while (pending.length) {
    const current = pending.pop()!
    if (ancestors.has(current)) continue
    ancestors.add(current)
    const row = rows.get(current)
    if (row) for (const parent of taskDependencyIds(row, property)) pending.push(parent)
  }
  return ancestors
}

function targetAt(session: Gesture): HTMLElement | undefined {
  const hit = document.elementFromPoint(session.point.x, session.point.y)?.closest<HTMLElement>('[data-timeline-row]')
  if (hit?.closest('[data-timeline-grid]') === session.grid) return hit
}

function dropState(session: Gesture, id: string): DependencyDropState {
  if (id === session.id) return 'self'
  if (session.ancestors.has(id)) return 'cycle'
  return session.successors.has(id) ? 'linked' : 'available'
}

function scrollNearPointer(session: Gesture): boolean {
  const { point, scroller, page } = session
  const bounds = scroller.getBoundingClientRect()
  const pageBounds = page?.getBoundingClientRect()
  const left = Math.max(0, bounds.left)
  const right = Math.min(innerWidth, bounds.right)
  const top = Math.max(0, pageBounds?.top ?? 0)
  const bottom = Math.min(innerHeight, pageBounds?.bottom ?? innerHeight)
  const x = point.y >= Math.max(bounds.top, top) && point.y < Math.min(bounds.bottom, bottom)
    ? dragEdgeSpeed(point.x, left, right) : 0
  const y = point.x >= left && point.x < right && point.y >= bounds.top - 28 && point.y <= bounds.bottom + 28
    ? dragEdgeSpeed(point.y, top, bottom) : 0
  const scrollLeft = scroller.scrollLeft
  const scrollTop = page?.scrollTop
  if (x) scroller.scrollLeft += x
  if (y && page) page.scrollTop += y
  return scroller.scrollLeft !== scrollLeft || page?.scrollTop !== scrollTop
}

function close(session: Gesture) {
  cancelAnimationFrame(session.frame)
  if (session.handle.hasPointerCapture(session.pointer)) session.handle.releasePointerCapture(session.pointer)
}

export function useTimelineDependencyDrag(
  grid: RefObject<HTMLDivElement | null>, pane: RefObject<HTMLDivElement | null>, rows: ReadonlyMap<string, BlockRecord>
) {
  const session = useRef<Gesture | undefined>(undefined)
  const [preview, setPreview] = useState<DependencyDragPreview>()

  function cancel() {
    const current = session.current
    if (!current) return
    session.current = undefined
    close(current)
    setPreview(undefined)
  }

  function update(current: Gesture) {
    const sourceBar = current.handle.closest('[data-timeline-row]')
    if (!sourceBar) { cancel(); return }
    const gridRect = current.grid.getBoundingClientRect()
    const source = sourceBar.getBoundingClientRect()
    const hit = targetAt(current)
    const id = hit?.dataset.timelineRow
    const target = id ? { id, state: dropState(current, id) } : undefined
    const targetRect = target?.state === 'available' ? hit?.getBoundingClientRect() : undefined
    const from = { x: source.right - gridRect.left - 1, y: source.top - gridRect.top + source.height / 2 }
    const to = {
      x: targetRect ? targetRect.left - gridRect.left + 2 : Math.max(0, Math.min(gridRect.width, current.point.x - gridRect.left)),
      y: targetRect ? targetRect.top - gridRect.top + targetRect.height / 2 : Math.max(0, Math.min(gridRect.height, current.point.y - gridRect.top))
    }
    setPreview({ sourceId: current.id, from, to, target })
  }

  useLayoutEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (!session.current || event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopImmediatePropagation()
      cancel()
    }
    function onScroll() {
      const current = session.current
      if (current?.dragging) update(current)
    }
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('blur', cancel)
      const current = session.current
      session.current = undefined
      if (current) close(current)
    }
  }, [])

  return {
    preview, cancel,
    isActive: () => Boolean(session.current),
    begin(event: PointerEvent<HTMLButtonElement>, source: BlockRecord, config: DatabaseDependencies) {
      if (session.current || !event.isPrimary || event.button !== 0 || !grid.current || !pane.current) return
      const handle = event.currentTarget
      const point = { x: event.clientX, y: event.clientY }
      const current: Gesture = { id: source.id, handle, pointer: event.pointerId, grid: grid.current, scroller: pane.current,
        page: verticalScrollPane(pane.current), point, start: point, dragging: false, frame: 0,
        ancestors: ancestorsOf(source.id, rows, config.predecessor_property),
        successors: new Set(taskDependencyIds(source, config.successor_property)) }
      event.preventDefault()
      event.stopPropagation()
      handle.focus({ preventScroll: true })
      handle.setPointerCapture(event.pointerId)
      session.current = current
      function tick() {
        if (session.current !== current) return
        if (!current.handle.isConnected) { cancel(); return }
        if (current.dragging && scrollNearPointer(current)) update(current)
        current.frame = requestAnimationFrame(tick)
      }
      current.frame = requestAnimationFrame(tick)
    },
    move(event: PointerEvent<HTMLButtonElement>) {
      const current = session.current
      if (!current || event.pointerId !== current.pointer) return
      current.point = { x: event.clientX, y: event.clientY }
      if (!current.dragging && Math.hypot(current.point.x - current.start.x, current.point.y - current.start.y) < 4) return
      current.dragging = true
      update(current)
    },
    finish(event: PointerEvent<HTMLButtonElement>) {
      const current = session.current
      if (!current || event.pointerId !== current.pointer) return
      current.point = { x: event.clientX, y: event.clientY }
      const dragged = current.dragging || Math.hypot(current.point.x - current.start.x, current.point.y - current.start.y) >= 4
      const id = dragged ? targetAt(current)?.dataset.timelineRow : undefined
      const click = !dragged && current.handle.contains(document.elementFromPoint(current.point.x, current.point.y))
      cancel()
      return { click, target: id ? { id, state: dropState(current, id) } : undefined }
    },
    interrupt(event: PointerEvent<HTMLButtonElement>) {
      if (session.current?.pointer === event.pointerId) cancel()
    }
  }
}
