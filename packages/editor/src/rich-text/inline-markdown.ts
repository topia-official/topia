import { pastedMarkdownRichText } from '@topia/core/shared'
import { Fragment } from 'prosemirror-model'
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { richTextToDoc } from './serializer.js'

const rules = [
  { pattern: /(?<!\*)\*\*\*([^*\n]+)\*\*\*$/, marks: ['bold', 'italic'] },
  { pattern: /(?<!\*)\*\*([^*\n]+)\*\*$/, marks: ['bold'] },
  { pattern: /(?<!\*)\*([^*\n]+)\*$/, marks: ['italic'] },
  { pattern: /(?<![\p{L}\p{N}_])___([^_\n]+)___$/u, marks: ['bold', 'italic'] },
  { pattern: /(?<![\p{L}\p{N}_])__([^_\n]+)__$/u, marks: ['bold'] },
  { pattern: /(?<![\p{L}\p{N}_])_([^_\n]+)_$/u, marks: ['italic'] },
  { pattern: /(?<!~)~~([^~\n]+)~~$/, marks: ['strike'] },
  { pattern: /(?<!~)~([^~\n]+)~$/, marks: ['strike'] },
  { pattern: /(?<!`)`([^`\n]+)`$/, marks: ['code'] }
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
  const ahead = state.doc.textBetween(end, Math.min(end + 3, state.doc.content.size), '', '\n')
  const filledBoldPair = !input?.getMeta('paste') && end + 2 <= state.doc.content.size &&
    ahead.startsWith('**') && ahead !== '***' &&
    !/^[*\s]$/.test(last)
  if (!arrow && !filledBoldPair && !/^[*_`~]$/.test(last)) return
  // Deleting a suffix or changing an existing mark must never activate dormant delimiters.
  let insertedAtCaret = !input
  input?.mapping.maps.at(-1)?.forEach((_oldFrom, _oldTo, from, to) => {
    if (from < end && to === end) insertedAtCaret = true
  })
  if (!insertedAtCaret) return

  const before = state.doc.textBetween(0, end, '', '\n')
  if (filledBoldPair) {
    const match = /(?<!\*)\*\*([^*\n]+)$/.exec(before)
    if (match && match[1].trim() === match[1] && !isEscaped(before, match.index) &&
        !state.doc.rangeHasMark(match.index, end + 2, state.schema.marks.code)) {
      const bold = state.schema.marks.bold.create()
      const active = state.storedMarks ?? state.selection.$from.marks()
      return state.tr.delete(end, end + 2).delete(match.index, match.index + 2)
        .addMark(match.index, end - 2, bold).setStoredMarks(bold.addToSet(active))
    }
  }
  if (arrow) {
    const start = arrowEnd - 2
    if (/[-<]$/.test(before.slice(0, start)) || isEscaped(before, start) ||
        state.doc.rangeHasMark(start, end, state.schema.marks.code)) return
    const symbol = state.schema.text('→', state.doc.resolve(start + 1).marks())
    return state.tr.replaceWith(start, arrowEnd, symbol)
      .setStoredMarks(state.storedMarks ?? state.doc.resolve(end).marks())
  }

  for (const {pattern, marks} of rules) {
    const match = pattern.exec(before)
    if (!match) continue
    const start = match.index
    if (marks[0] !== 'code' && match[1].trim() !== match[1]) return
    if (last === '_' && end < state.doc.content.size && /^[\p{L}\p{N}_]/u.test(state.doc.textBetween(end, end + 1))) return
    if (isEscaped(before, start) || state.doc.rangeHasMark(start, start + 1, state.schema.marks.code) ||
        state.doc.rangeHasMark(end - 1, end, state.schema.marks.code)) return
    const length = match[1].length
    const delimiter = (end - start - length) / 2
    const after = state.doc.resolve(end).marks()
    const formatted = state.tr.delete(end - delimiter, end).delete(start, start + delimiter)
    for (const name of marks) formatted.addMark(start, start + length, state.schema.marks[name].create())
    return formatted.setStoredMarks(after)
  }
}

export function inlineMarkdownPaste(state: EditorState, text: string): Transaction | undefined {
  const { from, to, $from, $to, empty } = state.selection
  const inherited = state.storedMarks ?? (empty ? $from.marks() : $from.marksAcross($to)) ?? []
  if (state.schema.marks.code.isInSet(inherited) || state.doc.rangeHasMark(from, to, state.schema.marks.code)) return
  const value = pastedMarkdownRichText(text)
  if (!value) return
  const nodes = richTextToDoc(value).children.map(node =>
    node.isText ? node.mark(node.marks.reduce((marks, mark) => mark.addToSet(marks), inherited)) : node)
  const content = Fragment.fromArray(nodes)
  const tr = state.tr.replaceWith(from, to, content)
  return tr.setSelection(TextSelection.create(tr.doc, from + content.size))
    .setStoredMarks(inherited).setMeta('inlineMarkdownParsed', true)
}
