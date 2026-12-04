import { plainTextToRichText, richTextToPlainText, type RichText, type RichTextDecoration } from '../types/block.js'
import { validTextOffset } from './text-offset.js'

export function sliceRichText(title: RichText, from: number, to = Infinity): RichText {
  const result: RichText = []
  let offset = 0
  for (const [text, marks] of title) {
    const part = text.slice(Math.max(0, from - offset), Math.max(0, to - offset))
    if (part) result.push(marks ? [part, marks] : [part])
    offset += text.length
    if (offset >= to) break
  }
  return result
}

function updateRichText(value: RichText, previous: string, next: string, caret?: number): RichText {
  if (previous === next) return value
  if (!value.some(([, marks]) => marks?.length)) return plainTextToRichText(next)

  let oldEnd = previous.length, newEnd = next.length
  const priorCaret = (caret ?? -1) + previous.length - next.length
  const exactEnd = caret !== undefined && validTextOffset(next, caret) && validTextOffset(previous, priorCaret) &&
    previous.slice(priorCaret) === next.slice(caret)
  if (exactEnd) { oldEnd = priorCaret; newEnd = caret }

  // The caret constrains the edit when identical adjacent characters carry different marks.
  let start = 0
  while (start < Math.min(oldEnd, newEnd) && previous[start] === next[start]) start++
  if (!validTextOffset(previous, start) || !validTextOffset(next, start)) start--
  if (!exactEnd) {
    while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === next[newEnd - 1]) { oldEnd--; newEnd-- }
    if (!validTextOffset(previous, oldEnd) || !validTextOffset(next, newEnd)) { oldEnd++; newEnd++ }
  }

  let marks: RichTextDecoration[] | undefined
  let offset = 0
  for (const [text, existing] of value) {
    const end = offset + text.length
    if (offset <= start && end >= oldEnd && offset < oldEnd && start < end && (offset < start || oldEnd < end)) {
      // Mentions and formulas describe the saved content, not newly entered characters.
      marks = existing?.filter(([type]) => ['b', 'i', '_', 's', 'c', 'h', 'a'].includes(type))
      break
    }
    offset = end
  }
  const inserted = next.slice(start, newEnd)
  const updated = sliceRichText(value, 0, start)
  if (inserted) updated.push(marks?.length ? [inserted, marks] : [inserted])
  updated.push(...sliceRichText(value, oldEnd))
  const result: RichText = []
  for (const segment of updated) {
    const tail = result.at(-1)
    if (tail && JSON.stringify(tail[1] ?? []) === JSON.stringify(segment[1] ?? [])) tail[0] += segment[0]
    else result.push(segment)
  }
  return result
}

/** Keep the marks behind a native plain-text field when editing an existing value. */
export function createRichTextDraft(raw: RichText = []) {
  const original: RichText = []
  let previousEndedInCR = false
  for (const segment of Array.isArray(raw) ? raw : []) {
    if (!Array.isArray(segment) || typeof segment[0] !== 'string' || !segment[0]) continue
    const [source, marks] = segment
    // Native textareas normalize CRLF, including when a line break straddles runs.
    const text = (previousEndedInCR && source.startsWith('\n') ? source.slice(1) : source).replace(/\r\n?/g, '\n')
    previousEndedInCR = source.endsWith('\r')
    if (text) original.push(Array.isArray(marks) && marks.length ? [text, marks] : [text])
  }
  const initialText = richTextToPlainText(original)
  let text = initialText
  let value = original
  const history = original.some(([, marks]) => marks?.length) ? new Map<string, RichText>() : undefined
  return {
    initialText,
    update(next: string, caret?: number, inputType?: string): RichText {
      if (next === text) return value
      const restoring = inputType === 'historyUndo' || inputType === 'historyRedo'
      const restored = restoring ? (next === initialText ? original : history?.get(next)) : undefined
      value = restored ?? updateRichText(value, text, next, caret)
      text = next
      if (history) {
        if (history.size >= 100) history.delete(history.keys().next().value!)
        history.set(text, value)
      }
      return value
    }
  }
}
