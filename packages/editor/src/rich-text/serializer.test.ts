import { describe, expect, it } from 'vitest'
import type { RichText } from '@topia/core/shared'
import {
  concatRichText,
  docToRichText,
  richTextToDoc,
  splitDocAtPos,
  splitDocAtRange
} from './serializer.js'

describe('RichText <-> ProseMirror serializer', () => {
  it('round-trips formatted segments, links, colors, mentions, and line breaks', () => {
    const input: RichText = [
      ['Hello '],
      ['Topia', [['b'], ['i'], ['h', 'blue']]],
      [' '],
      ['docs', [['a', 'https://example.com']]],
      [' '],
      ['Spec', [['p', 'page-123']]],
      ['\nLine 2']
    ]

    const doc = richTextToDoc(input)
    const output = docToRichText(doc)
    expect(output).toEqual(input)
  })

  it('splits formatted rich text at cursor position without losing marks', () => {
    const input: RichText = [
      ['Bold', [['b']]],
      ['World']
    ]
    const doc = richTextToDoc(input)
    const { before, after } = splitDocAtPos(doc, 2)
    expect(before).toEqual([['Bo', [['b']]]])
    expect(after).toEqual([
      ['ld', [['b']]],
      ['World']
    ])
  })

  it('preserves stored annotations when editing adjacent text', () => {
    const original: RichText = [
      ['录入日期', [['d', { type: 'date', start_date: '2026-12-01' }]]],
      ['x²', [['e', 'x^2']]],
      ['作者', [['m', 'person-1']]],
      ['旧备注']
    ]
    const doc = richTextToDoc(original)
    const { before } = splitDocAtPos(doc, 8)
    expect(concatRichText(before, [['新备注']])).toEqual([...original.slice(0, 3), ['新备注']])
  })

  it('replaces selected text range cleanly on Enter split (ABCD selecting BC -> A | D)', () => {
    const doc = richTextToDoc([['ABCD']])
    const { before, after } = splitDocAtRange(doc, 1, 3)
    expect(before).toEqual([['A']])
    expect(after).toEqual([['D']])
  })

  it('concatenates adjacent rich text segments cleanly', () => {
    const merged = concatRichText([['Hello ']], [['World', [['b']]]])
    expect(merged).toEqual([['Hello '], ['World', [['b']]]])
  })
})
