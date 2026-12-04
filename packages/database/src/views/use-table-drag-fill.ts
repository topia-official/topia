import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { FillAxis, GridArea, GridFill } from './table-fill.js'
import { dragEdgeSpeed, pinnedTableHeaderBottom, verticalScrollPane } from './table-scroll.js'

type Point = { x: number; y: number }
type Session = {
  table: HTMLTableElement
  scroller: HTMLDivElement
  scrollPane?: HTMLElement
  pointer: number
  start: Point
  point: Point
  source: GridArea
  rowIds: string[]
  columnOrder: string
  frame: number
  axis?: FillAxis
  preview?: GridFill
}

function scrollNearPointer(session: Session) {
  const { scroller, scrollPane, point } = session
  const bounds = scroller.getBoundingClientRect()
  const paneBounds = scrollPane?.getBoundingClientRect()
  const paneTop = Math.max(0, paneBounds?.top ?? 0)
  const bottom = Math.min(innerHeight, paneBounds?.bottom ?? innerHeight)
  const top = Math.max(paneTop, pinnedTableHeaderBottom(session.table) ?? paneTop)
  const left = Math.max(0, bounds.left)
  const right = Math.min(innerWidth, bounds.right)
  const x = session.axis !== 'rows' && point.y >= top && point.y < bottom ? dragEdgeSpeed(point.x, left, right) : 0
  const y = session.axis !== 'columns' && point.x >= left && point.x < right && point.y >= paneTop - 28
    ? dragEdgeSpeed(Math.max(point.y, top - 24), top, bottom) : 0
  const scrollLeft = scroller.scrollLeft
  const scrollTop = scrollPane?.scrollTop
  if (x) scroller.scrollLeft += x
  if (y && scrollPane) scrollPane.scrollTop += y
  return scroller.scrollLeft !== scrollLeft || scrollPane?.scrollTop !== scrollTop
}

function crossedThreshold({ point, start }: Session) {
  return Math.hypot(point.x - start.x, point.y - start.y) >= 4
}

export function useTableDragFill(
  scroller: RefObject<HTMLDivElement | null>, rowIds: string[], columnOrder: string, onCommit: (fill: GridFill) => void
) {
  const gesture = useRef<Session | undefined>(undefined)
  const [preview, setPreview] = useState<GridFill>()

  function stop() {
    const session = gesture.current
    if (!session) return
    gesture.current = undefined
    cancelAnimationFrame(session.frame)
    if (session.table.hasPointerCapture(session.pointer)) session.table.releasePointerCapture(session.pointer)
    setPreview(undefined)
  }

  function validLayout(session: Session) {
    return session.columnOrder === columnOrder && (rowIds === session.rowIds ||
      (rowIds.length === session.rowIds.length && rowIds.every((id, index) => id === session.rowIds[index])))
  }

  useLayoutEffect(() => {
    if (gesture.current && !validLayout(gesture.current)) stop()
  }, [rowIds, columnOrder])

  useLayoutEffect(() => {
    function escape(event: KeyboardEvent) {
      if (!gesture.current || event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      stop()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', stop)
      const session = gesture.current
      if (session) cancelAnimationFrame(session.frame)
      gesture.current = undefined
    }
  }, [])

  function update(session: Session) {
    const { point, start, source, table } = session
    if (!session.axis && !crossedThreshold(session)) return
    const pinnedBottom = pinnedTableHeaderBottom(table)
    const paneTop = Math.max(0, session.scrollPane?.getBoundingClientRect().top ?? 0)
    const targetY = pinnedBottom !== undefined && point.y >= paneTop ? Math.max(point.y, pinnedBottom + 1) : point.y
    const cell = document.elementFromPoint(point.x, targetY)?.closest<HTMLTableCellElement>('td[data-property-id]')
    if (!cell || cell.closest('table') !== table || cell.parentElement?.parentElement !== table.tBodies[0]) return
    const row = Number(cell.parentElement?.dataset.tableRowIndex)
    if (!Number.isInteger(row)) return
    const column = cell.cellIndex
    const vertical = row < source.top || row > source.bottom
    const horizontal = column < source.left || column > source.right
    if (!session.axis && (vertical || horizontal)) {
      session.axis = vertical && (!horizontal || Math.abs(point.y - start.y) >= Math.abs(point.x - start.x)) ? 'rows' : 'columns'
    }
    const axis = session.axis
    if (!axis || (axis === 'rows' ? !vertical : !horizontal)) {
      if (session.preview) {
        session.preview = undefined
        setPreview(undefined)
      }
      return
    }
    const area = axis === 'rows' ? { ...source, top: Math.min(row, source.top), bottom: Math.max(row, source.bottom) } :
      { ...source, left: Math.min(column, source.left), right: Math.max(column, source.right) }
    const previous = session.preview?.area
    if (previous && area.top === previous.top && area.bottom === previous.bottom &&
        area.left === previous.left && area.right === previous.right) return
    session.preview = { source, area, axis }
    setPreview(session.preview)
  }

  return {
    preview,
    begin(event: PointerEvent<HTMLTableElement>, source: GridArea) {
      if (gesture.current || event.button !== 0 || event.pointerType === 'touch' || !scroller.current) return
      const table = event.currentTarget
      const point = { x: event.clientX, y: event.clientY }
      const session: Session = { table, scroller: scroller.current, scrollPane: verticalScrollPane(scroller.current),
        pointer: event.pointerId, start: point, point, source, rowIds, columnOrder, frame: 0 }
      gesture.current = session
      event.preventDefault()
      event.stopPropagation()
      table.setPointerCapture(event.pointerId)
      const tick = () => {
        if (gesture.current !== session) return
        if (crossedThreshold(session) && scrollNearPointer(session)) update(session)
        session.frame = requestAnimationFrame(tick)
      }
      session.frame = requestAnimationFrame(tick)
    },
    move(event: PointerEvent<HTMLTableElement>) {
      const session = gesture.current
      if (!session || event.pointerId !== session.pointer) return false
      session.point = { x: event.clientX, y: event.clientY }
      update(session)
      return true
    },
    finish(event: PointerEvent<HTMLTableElement>) {
      const session = gesture.current
      if (!session || event.pointerId !== session.pointer) return false
      session.point = { x: event.clientX, y: event.clientY }
      update(session)
      stop()
      if (session.preview && validLayout(session)) onCommit(session.preview)
      return true
    },
    cancel(event: PointerEvent<HTMLTableElement>) {
      if (event.target === event.currentTarget && gesture.current?.pointer === event.pointerId) stop()
    }
  }
}
