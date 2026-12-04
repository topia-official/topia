import { expect, it } from 'vitest'
import type { EditorView } from 'prosemirror-view'
import { richTextSchema } from './schema.js'
import { pointerTextPosition } from './pointer-text-position.js'

it('places either edge of a shaped grapheme on a legal caret, including in RTL text', () => {
  for (const glyph of ['🌙', '👩🏽‍💻', '🇨🇳', 'e\u0301']) {
    const text = '甲' + glyph + '乙'
    const doc = richTextSchema.node('doc', null, richTextSchema.text(text))
    const end = 1 + glyph.length
    for (const rtl of [false, true]) {
      const leading = rtl ? 60 : 40
      const trailing = rtl ? 40 : 60
      const view = {
        dom: { getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 20 }) },
        state: { doc },
        posAtCoords: () => ({ pos: 2 }),
        coordsAtPos: (pos: number) => ({ left: pos === 1 ? leading : trailing, top: 0, bottom: 16 })
      } as unknown as EditorView
      expect(pointerTextPosition(view, leading, 8)).toBe(1)
      expect(pointerTextPosition(view, trailing, 8)).toBe(end)
    }
  }
})
