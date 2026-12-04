import type { RichTextEditorHandle } from './RichTextEditor.js'
import { richTextToPlainText, type BlockRecord } from '@topia/core/shared'

export function editorRows(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'))
    .filter(row => row.closest('[data-block-editor]') === root)
}

export interface RangePart {
  id: string
  from: number
  to: number
  handle?: RichTextEditorHandle
  text: string
  range?: Range
}

export function characterRange(
  root: HTMLElement, origin: HTMLElement, anchor: number, target: HTMLElement, head: number,
  handles: Map<string, RichTextEditorHandle>, blocks: Record<string, BlockRecord>
): RangePart[] {
  const rows = editorRows(root)
  const a = rows.indexOf(origin), b = rows.indexOf(target)
  if (a < 0 || b < 0) return []
  const forward = a < b || (a === b && anchor <= head)
  return rows.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap(row => {
    const id = row.dataset.blockId!
    const handle = handles.get(id)
    if (!handle && ['column', 'column_list'].includes(blocks[id]?.type)) return []
    const from = row === (forward ? origin : target) ? (forward ? anchor : head) : 0
    const to = row === (forward ? target : origin) ? (forward ? head : anchor) : handle?.size() ?? 0
    const text = handle ? richTextToPlainText(handle.slice(from, to)) : richTextToPlainText(blocks[id]?.properties.title)
    return [{ id, handle, from, to, text, range: handle?.domRange(from, to) }]
  })
}
