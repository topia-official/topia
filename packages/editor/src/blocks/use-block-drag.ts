import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { BlockDropPlacement } from '@topia/core/shared'
import { verticalDragScroll, type DragPoint } from '../drag-scroll.js'

export const BLOCK_DRAG_TYPE = 'application/x-topia-block'
export type BlockDragSelection = { sourceId: string; ids: ReadonlySet<string>; copy: boolean }

export interface BlockPageDrag {
  sourceId: string
  copy: boolean
  canDropOn: (pageId: string) => boolean
  dropOn: (page: { id: string; title: string }, copy: boolean) => Promise<void>
}

type DropTarget = { id: string; placement: BlockDropPlacement; marker: Element }

function dropTarget(root: HTMLElement, hit: Element | null, point: DragPoint, ids: ReadonlySet<string>): DropTarget | undefined {
  const row = hit?.closest<HTMLElement>('[data-block-id]')
  const id = row?.dataset.blockId
  if (!hit || !row?.hasAttribute('data-block-row') || !id || hit.closest('[data-block-editor]') !== root ||
      hit.closest('[data-editor-menu]')) return
  for (let ancestor: HTMLElement | null = row; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
    if (ids.has(ancestor.dataset.blockId ?? '') || ids.has(ancestor.dataset.syncedSourceId ?? '')) return
  }

  const empty = hit.closest('[data-empty-toggle]')
  const title = hit.closest('[data-toggle-title]')
  if (empty) return { id, placement: 'inside', marker: empty }
  const titleMarker = title && (row.querySelector(':scope > [data-empty-toggle]') ?? title)
  if (titleMarker && hit.closest('button[aria-expanded]')) return { id, placement: 'inside', marker: titleMarker }
  const rect = row.getBoundingClientRect()
  const x = (point.x - rect.left) / Math.max(1, rect.width)
  if (x < 0.14 && !title) return { id, placement: 'left', marker: row }
  if (x > 0.86) return { id, placement: 'right', marker: row }
  if (title && titleMarker) {
    const bounds = title.getBoundingClientRect()
    const y = (point.y - bounds.top) / Math.max(1, bounds.height)
    if (y >= 0.25 && y <= 0.75) {
      return { id, placement: 'inside', marker: titleMarker }
    }
    return { id, placement: y < 0.5 ? 'before' : 'after', marker: row }
  }
  return { id, placement: point.y < rect.top + rect.height / 2 ? 'before' : 'after', marker: row }
}

export function useBlockDrag(rootRef: RefObject<HTMLDivElement | null>, drag: BlockDragSelection | null,
  onDrop: (id: string, placement: BlockDropPlacement, copy: boolean) => void) {
  const drop = useRef(onDrop)
  drop.current = onDrop

  useLayoutEffect(() => {
    const editor = rootRef.current
    const view = editor?.ownerDocument.defaultView
    if (!drag || !editor || !view) return
    const root = editor, win = view, selection = drag, doc = root.ownerDocument
    const listeners = new AbortController()
    const scrolling = verticalDragScroll(root, point => preview(sample(point)), listeners.signal)
    let marked: DropTarget | undefined

    function preview(next?: DropTarget) {
      if (next?.marker === marked?.marker && next?.placement === marked?.placement) return
      marked?.marker.removeAttribute('data-block-drop-placement')
      next?.marker.setAttribute('data-block-drop-placement', next.placement)
      marked = next
    }

    function reset() {
      scrolling.stop()
      preview()
    }

    function hitInPane(point: DragPoint): Element | null {
      const hit = doc.elementFromPoint(point.x, point.y)
      const owner = hit?.closest('[data-block-editor]')
      if (!hit || (scrolling.pane && !scrolling.pane.contains(hit)) || (owner && owner !== root) || hit.closest('[data-editor-menu]')) return null
      return hit
    }

    function sample(point: DragPoint) {
      const hit = hitInPane(point)
      if (!hit) scrolling.stop()
      return dropTarget(root, hit, point, selection.ids)
    }

    function isBlockDrag(event: DragEvent): boolean {
      return Boolean(event.dataTransfer?.types.includes(BLOCK_DRAG_TYPE))
    }

    function onDragOver(event: DragEvent) {
      if (!isBlockDrag(event)) return
      const point = { x: event.clientX, y: event.clientY }
      const hit = hitInPane(point)
      if (!hit) { reset(); return }
      const target = dropTarget(root, hit, point, selection.ids)
      preview(target)
      if (target && event.dataTransfer) {
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = event.altKey || selection.copy ? 'copy' : 'move'
      }
      scrolling.update(point)
    }

    function onDropEvent(event: DragEvent) {
      if (!isBlockDrag(event)) return
      const target = sample({ x: event.clientX, y: event.clientY })
      reset()
      if (!(event.target instanceof Node) || !root.contains(event.target)) return
      // Consume internal drops even when invalid so an editable block never receives the dragged ID.
      event.preventDefault()
      event.stopPropagation()
      if (target && event.dataTransfer?.getData(BLOCK_DRAG_TYPE) === selection.sourceId) {
        drop.current(target.id, target.placement, event.altKey)
      }
    }

    const options = { capture: true, signal: listeners.signal }
    win.addEventListener('dragenter', onDragOver, options)
    win.addEventListener('dragover', onDragOver, options)
    win.addEventListener('drop', onDropEvent, options)
    win.addEventListener('dragend', reset, options)
    win.addEventListener('blur', reset, { signal: listeners.signal })
    win.addEventListener('dragleave', event => {
      if (!event.relatedTarget && (event.clientX <= 0 || event.clientX >= win.innerWidth ||
          event.clientY <= 0 || event.clientY >= win.innerHeight)) reset()
    }, options)
    return () => { reset(); listeners.abort() }
  }, [drag, rootRef])
}
