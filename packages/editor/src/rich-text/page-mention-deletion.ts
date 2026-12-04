import type { Node } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'
import { richTextSchema } from './schema.js'

type Direction = 'backward' | 'forward'

function mentionSpan(doc: Node, pos: number, direction: Direction) {
  const endpoint = doc.resolve(pos)
  const neighbor = direction === 'backward' ? endpoint.nodeBefore : endpoint.nodeAfter
  const mark = richTextSchema.marks.mention.isInSet(neighbor?.marks ?? [])
  if (!mark?.attrs.pageId) return

  let from = pos, to = pos
  for (let node = doc.resolve(from).nodeBefore; node && mark.isInSet(node.marks); node = doc.resolve(from).nodeBefore) {
    from -= node.nodeSize
  }
  for (let node = doc.resolve(to).nodeAfter; node && mark.isInSet(node.marks); node = doc.resolve(to).nodeAfter) {
    to += node.nodeSize
  }
  return { from, to }
}

export function pageMentionDeletionRange(doc: Node, from: number, to: number, direction: Direction = 'backward') {
  if (from === to) return mentionSpan(doc, from, direction)
  const start = mentionSpan(doc, from, 'forward')
  const end = mentionSpan(doc, to, 'backward')
  if (start || end) return { from: Math.min(from, start?.from ?? from), to: Math.max(to, end?.to ?? to) }
}

export function deletePageMention(view: EditorView, direction: Direction, flush: () => void): boolean {
  if (!view.editable || view.composing) return false
  const { doc, selection: { from, to } } = view.state
  const range = pageMentionDeletionRange(doc, from, to, direction)
  if (!range) return false
  flush()
  view.dispatch(view.state.tr.delete(range.from, range.to).scrollIntoView())
  flush()
  return true
}
