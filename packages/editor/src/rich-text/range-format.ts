import { isInlineFont, type RichText, type TextFormatMark } from '@topia/core/shared'
import type { SelectionBubbleInfo } from './RichTextEditor.js'

export const inlineMarks = {
  bold: ['b'], italic: ['i'], underline: ['_'], strike: ['s'], code: ['c']
} as const satisfies Record<string, TextFormatMark>

type ActiveMarks = SelectionBubbleInfo['activeMarks']
export type MixedMarks = Partial<Record<keyof ActiveMarks, boolean>>

export function rangeMarkState(titles: RichText[]): { active: ActiveMarks; mixed: MixedMarks } | undefined {
  const runs = titles.flat().filter(([text]) => text.length)
  if (!runs.length) return
  const mixed: MixedMarks = {}
  function common(key: keyof ActiveMarks, tag: TextFormatMark[0]) {
    const values = new Set(runs.map(([, decorations]) => {
      const mark = decorations?.find(item => item[0] === tag)
      return mark ? mark[1] ?? true : null
    }))
    if (values.size !== 1) { mixed[key] = true; return null }
    return values.values().next().value
  }
  const link = common('link', 'a'), color = common('color', 'h'), font = common('font', 'f')
  return { mixed, active: {
    bold: !!common('bold', 'b'), italic: !!common('italic', 'i'), underline: !!common('underline', '_'),
    strike: !!common('strike', 's'), code: !!common('code', 'c'),
    link: typeof link === 'string' ? link : null, color: typeof color === 'string' ? color : null,
    font: isInlineFont(font) ? font : null
  } }
}

export function rangeShortcut(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return
  const key = event.key.toLowerCase()
  if (event.shiftKey) return key === 's' ? inlineMarks.strike : undefined
  switch (key) {
    case 'b': return inlineMarks.bold
    case 'i': return inlineMarks.italic
    case 'u': return inlineMarks.underline
    case 'e': return inlineMarks.code
  }
}
