import type { EditorState, Transaction } from 'prosemirror-state'

const rules = [
  { pattern: /\*\*([^*\n]+)\*\*$/, name: 'bold' },
  { pattern: /(?<!\*)\*([^*\n]+)\*$/, name: 'italic' },
  { pattern: /~~([^~\n]+)~~$/, name: 'strike' },
  { pattern: /(?<!~)~([^~\n]+)~$/, name: 'strike' },
  { pattern: /`([^`\n]+)`$/, name: 'code' }
]

function isEscaped(text: string, start: number): boolean {
  return ((text.slice(0, start).match(/\\+$/)?.[0].length ?? 0) % 2) !== 0
}

export function inlineMarkdownTransaction(state: EditorState, input?: Transaction): Transaction | undefined {
  const { from: end, empty } = state.selection
  if (!empty || !end) return
  const last = state.doc.textBetween(end - 1, end, '', '\n')
  const arrowEnd = /^[ \u00a0\u3000]$/.test(last) ? end - 1 : end
  const arrow = (last === '>' || arrowEnd < end) && arrowEnd >= 2 && !input?.getMeta('paste') &&
    state.doc.textBetween(arrowEnd - 2, arrowEnd, '', '\n') === '->'
  if (!arrow && !/^[*`~]$/.test(last)) return
  // Deleting a suffix or changing an existing mark must never activate dormant delimiters.
  let insertedAtCaret = !input
  input?.mapping.maps.at(-1)?.forEach((_oldFrom, _oldTo, from, to) => {
    if (from < end && to === end) insertedAtCaret = true
  })
  if (!insertedAtCaret) return

  const before = state.doc.textBetween(0, end, '', '\n')
  if (arrow) {
    const start = arrowEnd - 2
    if (/[-<]$/.test(before.slice(0, start)) || isEscaped(before, start) ||
        state.doc.rangeHasMark(start, end, state.schema.marks.code)) return
    const symbol = state.schema.text('→', state.doc.resolve(start + 1).marks())
    return state.tr.replaceWith(start, arrowEnd, symbol)
      .setStoredMarks(state.storedMarks ?? state.doc.resolve(end).marks())
  }

  for (const {pattern, name} of rules) {
    const match = pattern.exec(before)
    if (!match) continue
    const start = match.index
    if (isEscaped(before, start) || state.doc.rangeHasMark(start, start + 1, state.schema.marks.code) ||
        state.doc.rangeHasMark(end - 1, end, state.schema.marks.code)) return
    const length = match[1].length
    const delimiter = (end - start - length) / 2
    const after = state.doc.resolve(end).marks()
    const mark = state.schema.marks[name].create()
    return state.tr.delete(end - delimiter, end).delete(start, start + delimiter)
      .addMark(start, start + length, mark).setStoredMarks(after)
  }
}
