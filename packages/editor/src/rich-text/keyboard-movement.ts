import type { Node as PMNode } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'

export type RangeDirection = 'left' | 'right' | 'up' | 'down'
export type ExtendSelection = (direction: RangeDirection, anchor: number, head: number, caretX: number) => boolean

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const graphemes = new WeakMap<PMNode, Intl.Segments>()

export function stepGrapheme(doc: PMNode, offset: number, direction: 'left' | 'right'): number | null {
  const index = direction === 'left' ? offset - 1 : offset
  if (index < 0 || index >= doc.content.size) return null
  let segments = graphemes.get(doc)
  if (!segments) {
    // Text nodes split at mark boundaries. Segment the complete inline document;
    // a hard break occupies exactly one model position, as does the replacement LF.
    segments = segmenter.segment(doc.textBetween(0, doc.content.size, '', '\n'))
    graphemes.set(doc, segments)
  }
  const cluster = segments.containing(index)!
  return direction === 'left' ? cluster.index : cluster.index + cluster.segment.length
}

type Box = ReturnType<EditorView['coordsAtPos']>

function compareLine(a: Box, b: Box): number {
  // Mixed font sizes can give caret boxes on one baseline different top edges.
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  if (overlap > 0 && overlap >= Math.min(a.bottom - a.top, b.bottom - b.top) / 2) return 0
  return Math.sign(a.top + a.bottom - b.top - b.bottom)
}

export function caretRectAt(view: EditorView, offset: number, x?: number): Box {
  const after = view.coordsAtPos(offset, 1)
  if (x === undefined || offset === 0 || offset === view.state.doc.content.size) return after
  const before = view.coordsAtPos(offset, -1)
  // A soft wrap has two visual carets for one logical offset. Keep the one
  // nearest the desired column when continuing a textarea-managed selection.
  return compareLine(before, after) && Math.abs(before.left - x) < Math.abs(after.left - x) ? before : after
}

// Visual lines are monotonic in document order even when the glyphs on a line
// are bidirectional. Locate the target row without hit-testing the viewport
// (which would also hit other blocks, floating menus or an off-screen neighbor).
function lineLimit(view: EditorView, line: Box, after: boolean): number {
  let low = 0, high = view.state.doc.content.size + 1
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2)
    const side = compareLine(view.coordsAtPos(mid, 1), line)
    if (side < 0 || (after && side === 0)) low = mid + 1
    else high = mid
  }
  return low
}

function nearestOnLine(view: EditorView, line: Box, x: number): number {
  const doc = view.state.doc
  const first = lineLimit(view, line, false)
  const last = Math.min(lineLimit(view, line, true), doc.content.size)
  let best = first, distance = Infinity
  for (let pos = first; pos <= last;) {
    for (const side of [1, -1]) {
      const rect = view.coordsAtPos(pos, side)
      if (compareLine(rect, line) !== 0) continue
      const delta = Math.abs(x - rect.left)
      if (delta < distance) { best = pos; distance = delta }
    }
    const next = stepGrapheme(doc, pos, 'right')
    if (next === null) break
    pos = next
  }
  return best
}

export function offsetAtVisualEdge(view: EditorView, edge: 'top' | 'bottom', x: number): number {
  const edgeOffset = edge === 'top' ? 0 : view.state.doc.content.size
  return nearestOnLine(view, view.coordsAtPos(edgeOffset, 1), x)
}

export function stepVisualLine(view: EditorView, offset: number, direction: 'up' | 'down', x: number): number | null {
  const line = caretRectAt(view, offset, x)
  const adjacent = direction === 'up' ? lineLimit(view, line, false) - 1 : lineLimit(view, line, true)
  if (adjacent < 0 || adjacent > view.state.doc.content.size) return null
  return nearestOnLine(view, view.coordsAtPos(adjacent, 1), x)
}

function readEndpoints(view: EditorView) {
  const sel = view.dom.ownerDocument.getSelection()
  if (!sel?.anchorNode || !sel.focusNode || !view.dom.contains(sel.anchorNode) || !view.dom.contains(sel.focusNode)) {
    return view.state.selection
  }
  return { anchor: view.posAtDOM(sel.anchorNode, sel.anchorOffset), head: view.posAtDOM(sel.focusNode, sel.focusOffset) }
}

function nativeHeadBox(view: EditorView, head: number): Box {
  const sel = view.dom.ownerDocument.getSelection()
  if (sel?.focusNode && view.dom.contains(sel.focusNode) && view.posAtDOM(sel.focusNode, sel.focusOffset) === head) {
    const range = view.dom.ownerDocument.createRange()
    range.setStart(sel.focusNode, sel.focusOffset)
    range.collapse(true)
    const rect = range.getBoundingClientRect?.()
    if (rect && rect.bottom > rect.top && rect.width < 1) return rect
  }
  return view.coordsAtPos(head, 1)
}

export function caretXAt(view: EditorView, offset: number): number {
  return nativeHeadBox(view, offset).left
}

export function extendAtBoundary(view: EditorView, event: KeyboardEvent, composing: boolean,
  goal: { current: number | null }, extend?: ExtendSelection): boolean {
  const directions = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const
  if (!extend || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || composing ||
      view.composing || event.isComposing || event.keyCode === 229 || !Object.hasOwn(directions, event.key)) {
    if (event.key !== 'Shift') goal.current = null
    return false
  }
  const direction = directions[event.key as keyof typeof directions]
  const { anchor, head } = readEndpoints(view)
  const size = view.state.doc.content.size
  if (direction === 'left' || direction === 'right') {
    goal.current = null
    if (head !== (direction === 'left' ? 0 : size)) return false
  }
  const box = nativeHeadBox(view, head)
  if (direction === 'up' || direction === 'down') {
    goal.current ??= box.left
    const edge = direction === 'up' ? 0 : size
    if (compareLine(box, view.coordsAtPos(edge, 1)) !== 0) return false
  }
  if (!extend(direction, anchor, head, goal.current ?? box.left)) return false
  event.preventDefault()
  event.stopPropagation()
  return true
}
