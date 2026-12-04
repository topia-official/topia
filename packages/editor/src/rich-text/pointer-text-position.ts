import type { Node as PMNode } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const segmentsByDoc = new WeakMap<PMNode, Intl.Segments>()

export function pointerTextPosition(view: EditorView, x: number, y: number): number {
  const bounds = view.dom.getBoundingClientRect()
  const left = Math.max(bounds.left + 1, Math.min(x, bounds.right - 1))
  const top = Math.max(bounds.top + 1, Math.min(y, bounds.bottom - 1))
  const doc = view.state.doc
  const hit = view.posAtCoords({ left, top })?.pos ?? doc.content.size
  if (hit === 0 || hit === doc.content.size) return hit

  // ProseMirror positions count UTF-16 units. Font shaping can put a hit inside
  // one emoji or accent cluster. Find the closer visible caret on either edge.
  let segments = segmentsByDoc.get(doc)
  if (!segments) {
    segments = segmenter.segment(doc.textBetween(0, doc.content.size, '', '\n'))
    segmentsByDoc.set(doc, segments)
  }
  const cluster = segments.containing(hit)
  if (!cluster || cluster.index === hit) return hit
  const start = cluster.index
  const end = start + cluster.segment.length
  const distance = (pos: number, side: number) => {
    const caret = view.coordsAtPos(pos, side)
    return Math.hypot(left - caret.left, Math.max(0, caret.top - top, top - caret.bottom))
  }
  return distance(start, 1) < distance(end, -1) ? start : end
}
