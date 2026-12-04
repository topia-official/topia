import { isInlineFont } from '../inline-fonts.js'
import { richTextToPlainText } from '../types/block.js'
import type { BlockRecord, RichText, RichTextDecoration, TextFormatMark, TextFormatMode, TextFormatRange } from '../types/block.js'
import type { Operation } from '../types/transaction.js'
import { isParagraphType, safeLink } from './clipboard-paragraph.js'
import { validTextOffset } from './text-offset.js'

function validFormatMark(mark: TextFormatMark, mode: TextFormatMode): boolean {
  if (!Array.isArray(mark)) return false
  if (mark.length === 1) return ['b', 'i', '_', 's', 'c'].includes(mark[0])
  if (mark.length !== 2 || typeof mark[1] !== 'string') return false
  const [kind, value] = mark
  if (kind === 'h') return (mode === 'unset' && value === '') || /^[a-zA-Z0-9_-]+$/.test(value)
  if (kind === 'f') return isInlineFont(value)
  if (kind !== 'a') return false
  if (mode === 'unset' && value === '') return true
  return !!value.trim() && !/[\u0000-\u001f\u007f]/.test(value) && safeLink(value)
}

function sameMark(existing: RichTextDecoration, target: TextFormatMark): boolean {
  return existing[0] === target[0] && existing[1] === target[1]
}

interface SelectedRuns extends TextFormatRange {
  title: RichText
  first: number
  last: number
  offset: number
}

// Keep untouched runs verbatim, including marks this operation doesn't edit.
// Only split a run when the selected part actually needs to change.
function rewrite(range: SelectedRuns, mark: TextFormatMark, remove: boolean): RichText | undefined {
  let next: RichText | undefined
  let offset = range.offset
  for (let i = range.first; i <= range.last; i++) {
    const segment = range.title[i]
    const [text, marks = []] = segment
    const start = Math.max(0, range.from - offset)
    const end = Math.min(text.length, range.to - offset)
    offset += text.length
    const matches = marks.filter(existing => existing[0] === mark[0])
    if (end <= start || (remove ? matches.length === 0 : matches.length === 1 && sameMark(matches[0], mark))) {
      next?.push(segment)
      continue
    }
    next ??= range.title.slice(0, i)
    if (start) next.push(segment[1] ? [text.slice(0, start), marks] : [text.slice(0, start)])
    const updated = marks.filter(existing => existing[0] !== mark[0])
    if (!remove) updated.push(mark)
    const middle = text.slice(start, end)
    next.push(updated.length ? [middle, updated] : [middle])
    if (end < text.length) next.push(segment[1] ? [text.slice(end), marks] : [text.slice(end)])
  }
  return next?.concat(range.title.slice(range.last + 1))
}

export function planTextFormatting(
  ranges: TextFormatRange[], mark: TextFormatMark, mode: TextFormatMode, read: (id: string) => BlockRecord | undefined
): Operation[] {
  if (!['toggle', 'set', 'unset'].includes(mode) || !validFormatMark(mark, mode)) throw new Error('Invalid text format')
  if (!Array.isArray(ranges)) throw new Error('Expected text ranges')
  const seen = new Set<string>()
  const selected: SelectedRuns[] = []
  let allMarked = true
  for (const range of ranges) {
    if (!range || typeof range.blockId !== 'string' || seen.has(range.blockId)) throw new Error('Invalid or duplicate format range')
    seen.add(range.blockId)
    const block = read(range.blockId)
    if (!block || !isParagraphType(block.type)) throw new Error('Selected text block is unavailable')
    const title = block.properties.title ?? []
    const { from, to } = range
    const plain = richTextToPlainText(title)
    if (from > to || !validTextOffset(plain, from) || !validTextOffset(plain, to)) throw new Error('Invalid text range endpoints')
    if (from === to) continue

    let offset = 0, first = -1, last = -1, firstOffset = 0
    for (let i = 0; i < title.length && offset < to; i++) {
      const [text, marks] = title[i]
      if (text.length && offset + text.length > from) {
        if (first < 0) { first = i; firstOffset = offset }
        last = i
        if (mode === 'toggle' && allMarked && !marks?.some(existing => sameMark(existing, mark))) allMarked = false
      }
      offset += text.length
    }
    selected.push({ ...range, title, first, last, offset: firstOffset })
  }
  const remove = mode === 'unset' || (mode === 'toggle' && allMarked)
  const operations: Operation[] = []
  for (const range of selected) {
    const title = rewrite(range, mark, remove)
    if (title) operations.push({ table: 'block', id: range.blockId, path: ['properties', 'title'], command: 'set', args: title })
  }
  return operations
}
