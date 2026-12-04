// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import type { EditorView } from 'prosemirror-view'
import { richTextToDoc } from './serializer.js'
import { caretRectAt, caretXAt, extendAtBoundary, offsetAtVisualEdge, stepGrapheme, stepVisualLine } from './keyboard-movement.js'

type Line = { start: number; xs: number[] }
// jsdom supplies a real DOM Selection but no layout engine. Describe Chromium's
// two caret boxes at a wrap explicitly, in viewport coordinates.
function measured(text: string, lines: Line[]) {
  const dom = document.createElement('div')
  const node = document.createTextNode(text)
  dom.tabIndex = -1
  dom.append(node)
  document.body.replaceChildren(dom)
  const view = {
    dom, state: { doc: richTextToDoc([[text]]), selection: { anchor: 0, head: 0 } },
    posAtDOM: (_node: Node, offset: number) => offset,
    coordsAtPos(pos: number, side = 1) {
      const matches = lines.filter(line => line.start <= pos && pos < line.start + line.xs.length)
      const line = (side < 0 ? matches[0] : matches.at(-1))!
      const top = 100 + lines.indexOf(line) * 21, left = line.xs[pos - line.start]
      return { top, bottom: top + 16, left, right: left }
    }
  } as unknown as EditorView
  return { view, node }
}

describe('keyboard range movement', () => {
  it('steps through full graphemes and hard breaks, including clusters split across mark runs', () => {
    const doc = richTextToDoc([['甲e'], ['\u0301👩', [['b']]], ['🏽‍💻🇨🇳\n\n尾']])
    const boundaries = [0]
    for (const glyph of ['甲', 'e\u0301', '👩🏽‍💻', '🇨🇳', '\n', '\n', '尾']) boundaries.push(boundaries.at(-1)! + glyph.length)
    for (let i = 0; i < boundaries.length; i++) {
      expect(stepGrapheme(doc, boundaries[i], 'right')).toBe(boundaries[i + 1] ?? null)
      expect(stepGrapheme(doc, boundaries[i], 'left')).toBe(boundaries[i - 1] ?? null)
    }
    expect(stepGrapheme(doc, 2, 'left')).toBe(1)
    expect(stepGrapheme(doc, 2, 'right')).toBe(3)
  })

  it('moves a visual line at a time with a persistent x and disambiguates both sides of a wrap', () => {
    const { view } = measured('abcdef\n\nxyz', [
      { start: 0, xs: [10, 20, 30, 40] }, { start: 3, xs: [10, 20, 30, 40] },
      { start: 7, xs: [10] }, { start: 8, xs: [10, 20, 30, 40] }
    ])
    expect(caretRectAt(view, 3)).toEqual({ left: 10, right: 10, top: 121, bottom: 137 })
    expect(caretRectAt(view, 3, 10)).toEqual(caretRectAt(view, 3))
    expect(caretRectAt(view, 3, 40)).toEqual({ left: 40, right: 40, top: 100, bottom: 116 })
    expect(stepVisualLine(view, 0, 'up', 10)).toBeNull()
    expect(stepVisualLine(view, 3, 'down', 40)).toBe(6)
    expect(stepVisualLine(view, 3, 'up', 10)).toBe(0)
    expect(stepVisualLine(view, 6, 'down', 40)).toBe(7)
    expect(stepVisualLine(view, 7, 'down', 40)).toBe(11)
    expect(stepVisualLine(view, 11, 'up', 40)).toBe(7)
    expect(stepVisualLine(view, 7, 'up', 40)).toBe(6)
    expect(stepVisualLine(view, 11, 'down', 40)).toBeNull()
    expect(offsetAtVisualEdge(view, 'top', 300)).toBe(3)
    expect(offsetAtVisualEdge(view, 'bottom', -1)).toBe(8)
  })

  it('returns legal caret positions in emoji and empty blocks without changing native selection or focus', () => {
    const { view, node } = measured('甲🌙乙', [{ start: 0, xs: [10, 23, 30, 39, 48] }])
    const input = document.createElement('textarea')
    document.body.append(input)
    input.focus()
    const selection = document.getSelection()!
    selection.setBaseAndExtent(node, 4, node, 1)
    expect(caretXAt(view, 1)).toBe(23)
    expect(offsetAtVisualEdge(view, 'top', 31)).toBe(1)
    expect(offsetAtVisualEdge(view, 'bottom', 38)).toBe(3)
    expect(stepVisualLine(view, 1, 'up', 23)).toBeNull()
    expect(document.activeElement).toBe(input)
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([node, 4, node, 1])
    const empty = measured('', [{ start: 0, xs: [10] }]).view
    expect(offsetAtVisualEdge(empty, 'top', 47)).toBe(0)
    expect(stepVisualLine(empty, 0, 'down', 47)).toBeNull()
  })

  it('hands off only when the directed DOM head leaves the block, preserving anchor, goal x and native keys', () => {
    const { view, node } = measured('abcdef', [{ start: 0, xs: [10, 20, 30, 40] }, { start: 3, xs: [10, 20, 30, 40] }])
    const extend = vi.fn(() => true)
    const goal = { current: null }
    const press = (key: string, extra: KeyboardEventInit = {}, composing = false) => {
      const event = new KeyboardEvent('keydown', { key, shiftKey: true, cancelable: true, ...extra })
      const handled = extendAtBoundary(view, event, composing, goal, extend)
      expect(event.defaultPrevented).toBe(handled)
      return handled
    }
    const select = (anchor: number, head: number) => document.getSelection()!.setBaseAndExtent(node, anchor, node, head)
    select(5, 1)
    expect(press('ArrowLeft')).toBe(false)
    expect(press('ArrowDown')).toBe(false)
    select(5, 6)
    expect(press('ArrowDown')).toBe(true)
    expect(extend).toHaveBeenLastCalledWith('down', 5, 6, 20)
    select(4, 0)
    for (const modifiers of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: false }]) {
      expect(press('ArrowLeft', modifiers)).toBe(false)
    }
    expect(press('ArrowLeft', {}, true)).toBe(false)
    expect(press('ArrowLeft')).toBe(true)
    expect(extend).toHaveBeenLastCalledWith('left', 4, 0, 10)
    select(6, 6)
    expect(press('ArrowRight')).toBe(true)
    expect(extend).toHaveBeenLastCalledWith('right', 6, 6, 40)
    extend.mockReturnValue(false)
    expect(press('ArrowRight')).toBe(false)
  })
})
