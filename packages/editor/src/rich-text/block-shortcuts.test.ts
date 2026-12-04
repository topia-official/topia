// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blockPrefix, blockTypeShortcut, blockTypeShortcutLabel } from './block-shortcuts.js'

const blockTypes = [
  'text', 'header', 'sub_header', 'sub_sub_header', 'to_do',
  'bulleted_list', 'numbered_list', 'toggle', 'code', 'page'
]

function keydown(init: KeyboardEventInit) {
  return new KeyboardEvent('keydown', { code: 'Digit1', key: '!', cancelable: true, ...init })
}

afterEach(() => vi.restoreAllMocks())

describe.each(['MacIntel', 'Win32', 'Linux x86_64'])('block type shortcuts on %s', platform => {
  const mac = platform === 'MacIntel'
  const primary = mac ? { metaKey: true, altKey: true } : { ctrlKey: true, shiftKey: true }

  it('matches each physical digit and labels the corresponding command', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    for (const [digit, type] of blockTypes.entries()) {
      const code = 'Digit' + digit
      expect(blockTypeShortcut(keydown({ ...primary, code }))).toBe(type)
      expect(blockTypeShortcutLabel(type)).toBe((mac ? '⌘⌥' : 'Ctrl+Shift+') + digit)
      if (!mac) expect(blockTypeShortcut(keydown({ ctrlKey: true, altKey: true, code }))).toBe(type)
    }
    expect(blockTypeShortcutLabel('quote')).toBeUndefined()
  })

  it('requires an exact platform chord', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    for (let mask = 0; mask < 16; mask++) {
      const ctrlKey = Boolean(mask & 1), shiftKey = Boolean(mask & 2)
      const altKey = Boolean(mask & 4), metaKey = Boolean(mask & 8)
      const expected = mac ? mask === 12 : mask === 3 || mask === 5
      expect(blockTypeShortcut(keydown({ ctrlKey, shiftKey, altKey, metaKey })))
        .toBe(expected ? 'header' : undefined)
    }
  })

  it('ignores repeats, composing and consumed events, and other physical keys', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    for (const init of [{ repeat: true }, { isComposing: true }, { keyCode: 229 }, { code: 'Numpad1', key: '1' }]) {
      expect(blockTypeShortcut(keydown({ ...primary, ...init }))).toBeUndefined()
    }
    const consumed = keydown(primary)
    consumed.preventDefault()
    expect(blockTypeShortcut(consumed)).toBeUndefined()
  })
})

it('leaves AltGraph text entry alone on the legacy Ctrl+Alt chord', () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
  const event = keydown({ ctrlKey: true, altKey: true })
  vi.spyOn(event, 'getModifierState').mockImplementation(key => key === 'AltGraph')
  expect(blockTypeShortcut(event)).toBeUndefined()
})


it('creates each heading and toggle heading from Markdown shortcuts', () => {
  const headings = ['header', 'sub_header', 'sub_sub_header', 'heading_4'] as const
  for (const [index, heading] of headings.entries()) {
    const hashes = '#'.repeat(index + 1)
    const type = 'toggle_header_' + (index + 1)
    expect(blockPrefix(hashes + ' 内容')).toEqual({type: heading, length: hashes.length + 1})
    expect(blockPrefix('> 内容', heading)).toEqual({type, length: 2})
    expect(blockPrefix(hashes + '　内容', 'toggle')).toEqual({type, length: hashes.length + 1})
    expect(blockPrefix('> ' + hashes + ' 内容')).toEqual({type, length: hashes.length + 3})
    expect(blockPrefix(hashes + ' > 内容')).toEqual({type, length: hashes.length + 3})
  }
  expect(blockPrefix('> 内容', 'quote')).toBeUndefined()
  expect(blockPrefix('>> 内容', 'header')).toBeUndefined()
  expect(blockPrefix('##### 内容', 'toggle')).toBeUndefined()
  expect(blockPrefix('>\n内容', 'header')).toBeUndefined()
})

it('recognizes typed continuation numbers and leaves unfinished markers and decimals alone', () => {
  for (const type of ['text', 'bulleted_list'] as const) {
    for (const prefix of ['2. ', '3.　', '10. ', '123456789. ']) {
      expect(blockPrefix(prefix + '内容', type)).toEqual({type: 'numbered_list', length: prefix.length})
    }
    for (const text of ['2.', '2.5 ', '版本2. ', '2.\n', '1234567890. ']) {
      expect(blockPrefix(text, type)).toBeUndefined()
    }
  }
  expect(blockPrefix('2. ', 'code')).toBeUndefined()
})

it('uses a lowercase letter and a space to start a lettered list', () => {
  for (const letter of ['a', 'b', 'c', 'd', 'z']) {
    expect(blockPrefix(letter + '. ')).toEqual({type: 'numbered_list', length: 3, listFormat: 'letters'})
  }
  expect(blockPrefix('a.b')).toBeUndefined()
  expect(blockPrefix('b. ', 'code')).toBeUndefined()
})
