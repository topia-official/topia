import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import { richTextSchema as schema } from './schema.js'
import { inlineMarkdownTransaction } from './inline-markdown.js'

describe('typed inline Markdown', () => {
  const formatted = (literal: string) => {
    const state = EditorState.create({ schema })
    const input = state.tr.insertText(literal)
    const next = state.apply(input)
    return inlineMarkdownTransaction(next, input)
  }
  it('recognizes single and double delimiters without treating an unfinished bold span as italic', () => {
    for (const [text, name] of [['**中文**','bold'], ['*中文*','italic'], ['~中文~','strike'], ['~~中文~~','strike'], ['`中文`','code']]) {
      const result = formatted(text)!
      expect(result.doc.textContent).toBe('中文')
      expect(result.doc.firstChild?.marks[0].type.name).toBe(name)
    }
    for (const literal of ['**中文*', '~~中文~', '\\*中文*']) expect(formatted(literal)).toBeUndefined()
  })
  it('preserves inner links, outside formatting, and the caret in the middle of a paragraph', () => {
    const bold = schema.marks.bold.create(), link = schema.marks.link.create({ href:'https://example.org' })
    const doc = schema.nodes.doc.create(null,[schema.text('*', [bold]),schema.text('中文',[bold,link]),schema.text('后',[bold])])
    const state = EditorState.create({doc, selection: TextSelection.create(doc,3)})
    const input = state.tr.insertText('*')
    const result = inlineMarkdownTransaction(state.apply(input),input)!
    expect(result.doc.textContent).toBe('中文后')
    expect(result.doc.firstChild?.marks.map(m=>m.type.name)).toEqual(['bold','italic','link'])
    expect(result.selection.head).toBe(2)
    expect(result.storedMarks).toEqual([bold])
  })
  it('keeps code spans literal and never pairs delimiters across a hard break', () => {
    for (const doc of [
      schema.nodes.doc.create(null,schema.text('*甲',[schema.marks.code.create()])),
      schema.nodes.doc.create(null,[schema.text('*甲'),schema.nodes.hard_break.create(),schema.text('乙')])
    ]) {
      const state = EditorState.create({doc, selection:TextSelection.atEnd(doc)})
      const input = state.tr.insertText('*')
      expect(inlineMarkdownTransaction(state.apply(input),input)).toBeUndefined()
    }
  })
  it('converts immediately when the closing angle bracket is typed', () => {
    for (const prefix of ['', '中文']) {
      const doc = schema.nodes.doc.create(null, schema.text(prefix + '-尾'))
      const state = EditorState.create({ doc, selection: TextSelection.create(doc, prefix.length + 1) })
      const input = state.tr.insertText('>')
      const result = inlineMarkdownTransaction(state.apply(input), input)!
      expect(result.doc.textContent).toBe(prefix + '→尾')
      expect(result.selection.head).toBe(prefix.length + 1)
    }
  })
  it('turns a typed arrow into a symbol while retaining the space, formatting, and caret', () => {
    const bold = schema.marks.bold.create()
    const doc = schema.nodes.doc.create(null, schema.text('甲->乙', [bold]))
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3) })
    for (const space of [' ', '\u00a0', '\u3000']) {
      const input = state.tr.insertText(space)
      const result = inlineMarkdownTransaction(state.apply(input), input)!
      expect(result.doc.textContent).toBe('甲→' + space + '乙')
      expect(result.doc.firstChild?.marks).toEqual([bold])
      expect(result.selection.head).toBe(3)
    }
  })
  it('leaves escaped arrows, longer ASCII arrows, code, and paste literal', () => {
    for (const literal of ['-', '\\->', '-->', '<->', '\\-> ', '--> ', '<-> ', '->\n']) expect(formatted(literal)).toBeUndefined()
    const doc = schema.nodes.doc.create(null, schema.text('->', [schema.marks.code.create()]))
    const state = EditorState.create({ doc, selection: TextSelection.atEnd(doc) })
    const typedSpace = state.tr.insertText(' ')
    expect(inlineMarkdownTransaction(state.apply(typedSpace), typedSpace)).toBeUndefined()
    const blank = EditorState.create({ schema })
    const pastedArrow = blank.tr.insertText('-> ').setMeta('paste', true)
    expect(inlineMarkdownTransaction(blank.apply(pastedArrow), pastedArrow)).toBeUndefined()
  })
})
