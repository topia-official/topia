import { selectionScrollPane } from './menus/menu-hooks.js'

export interface DragPoint { x: number; y: number }

export function verticalDragScroll(root: HTMLElement, onScroll: (point: DragPoint) => void, signal: AbortSignal) {
  const doc = root.ownerDocument
  const win = doc.defaultView ?? window
  const pane = selectionScrollPane(root)
  const scroller = pane ?? doc.scrollingElement
  let point: DragPoint | undefined
  let frame = 0

  const bounds = () => {
    const rect = pane?.getBoundingClientRect()
    return { top: Math.max(0, rect?.top ?? 0), bottom: Math.min(win.innerHeight, rect?.bottom ?? win.innerHeight),
      left: Math.max(0, rect?.left ?? 0), right: Math.min(win.innerWidth, rect?.right ?? win.innerWidth) }
  }
  const scrollTop = () => scroller?.scrollTop ?? 0

  function amount(): number {
    if (!point || !scroller || scroller.scrollHeight <= scroller.clientHeight) return 0
    const { x, y } = point
    const { top, bottom, left, right } = bounds()
    if (x < left || x > right) return 0
    const margin = Math.min(56, (bottom - top) / 3)
    if (margin <= 0) return 0
    if (y < top + margin) return -Math.min(22, Math.ceil((top + margin - y) * 22 / margin))
    if (y > bottom - margin) return Math.min(22, Math.ceil((y - bottom + margin) * 22 / margin))
    return 0
  }

  function tick() {
    frame = 0
    if (!scroller || !point || signal.aborted) return
    const delta = amount(), previous = scrollTop()
    if (delta) scroller.scrollTop += delta
    if (scrollTop() !== previous) frame = win.requestAnimationFrame(tick)
  }

  function stop() {
    if (frame) win.cancelAnimationFrame(frame)
    frame = 0
    point = undefined
  }

  const update = (next: DragPoint) => {
    point = next
    if (!frame && amount()) frame = win.requestAnimationFrame(tick)
  }

  // This covers application-driven scrolling, trackpads, and native text selection.
  const scrollEvents = pane ?? doc
  scrollEvents.addEventListener('scroll', () => { if (point) onScroll(point) }, { signal })
  signal.addEventListener('abort', stop, { once: true })
  return { pane, bounds, scrollTop, update, stop }
}
