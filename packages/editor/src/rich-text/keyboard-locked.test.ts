// @vitest-environment jsdom
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RichTextEditor, type RichTextEditorHandle } from './RichTextEditor.js'

it('restores a directed native range to a locked editor and routes its next Shift+Arrow', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const bounds = () => new DOMRect(10, 0, 0, 18)
  const oldRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [bounds()] })
  const oldBounds = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: bounds })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const ref = createRef<RichTextEditorHandle>()
  const extend = vi.fn(() => true)
  const noop = () => {}
  try {
    await act(async () => root.render(createElement(RichTextEditor, {
      ref, value: [['甲🌙乙']], blockId: 'locked', blockType: 'text', readOnly: true, onExtendSelection: extend,
      onChange: noop, onSplit: noop, onBackspaceAtStart: noop, onIndent: noop, onOutdent: noop,
      onNavigateVertical: noop, onMarkdownPrefix: async () => 0,
      onSelectionBubble: noop, onMentionChange: noop, onSlashChange: noop
    })))
    const editor = host.querySelector<HTMLElement>('.ProseMirror')!
    expect(editor.getAttribute('contenteditable')).toBe('false')
    expect(editor.getAttribute('tabindex')).toBe('-1')
    const proxy = document.createElement('textarea')
    host.append(proxy)
    proxy.focus()
    proxy.value = '甲🌙乙'
    proxy.setSelectionRange(1, 3, 'backward')
    expect(ref.current!.caretRectAt(1)).toMatchObject({ left: 10, right: 10, top: 0, bottom: 18 })
    expect(document.activeElement).toBe(proxy)
    expect([proxy.selectionStart, proxy.selectionEnd, proxy.selectionDirection]).toEqual([1, 3, 'backward'])
    ref.current!.selectRange(3, 0)
    expect(document.activeElement).toBe(editor)
    const selection = document.getSelection()!
    expect(selection.toString()).toBe('甲🌙')
    const key = new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true, cancelable: true })
    editor.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(true)
    expect(extend).toHaveBeenCalledWith('left', 3, 0, 10)
    expect(selection.toString()).toBe('甲🌙')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    if (oldBounds) Object.defineProperty(Range.prototype, 'getBoundingClientRect', oldBounds)
    else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
    if (oldRects) Object.defineProperty(Range.prototype, 'getClientRects', oldRects)
    else Reflect.deleteProperty(Range.prototype, 'getClientRects')
    vi.unstubAllGlobals()
  }
})
