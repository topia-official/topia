import { describe, expect, it } from 'vitest'
import type { RichText } from '../types/block.js'
import { createRichTextDraft } from './rich-text-draft.js'

describe('editing plain text over a rich title', () => {
  it('retains disjoint formatted runs through successive edits and native undo', () => {
    const original: RichText = [['上线'], ['计划', [['b']]], [' 看 '], ['文档', [['a', 'https://example.org']]], ['旧']]
    const draft = createRichTextDraft(original)
    const first: RichText = [['新版上线'], ...original.slice(1)]
    expect(draft.update('新版上线计划 看 文档旧', 2, 'insertText')).toEqual(first)
    expect(draft.update('新版上线计划 看 文档新', 12, 'insertText')).toEqual([...first.slice(0, -1), ['新']])
    expect(draft.update('新版上线计划 看 文档旧', 12, 'historyUndo')).toEqual(first)
    expect(draft.update('上线计划 看 文档旧', 0, 'historyUndo')).toEqual(original)
    expect(original[0][0]).toBe('上线')
  })

  it('uses the caret to distinguish repeated characters with different marks', () => {
    const draft = createRichTextDraft([['同', [['b']]], ['同', [['i']]], ['同']])
    expect(draft.update('同同', 1, 'deleteContentBackward')).toEqual([['同', [['b']]], ['同']])
  })

  it('keeps an edited emoji intact and preserves links on the surrounding characters', () => {
    const link = [['a', 'https://example.org']] as [['a', string]]
    const original: RichText = [['看'], ['文😀档', link], ['，完毕']]
    const draft = createRichTextDraft(original)
    expect(draft.update('看文😁档，完毕')).toEqual([['看'], ['文😁档', link], ['，完毕']])
    expect(draft.update('看文😁档！ ，完毕', 7)).toEqual([['看'], ['文😁档', link], ['！ ，完毕']])
  })

  it('matches the textarea line endings without discarding marks on later lines', () => {
    const draft = createRichTextDraft([['旧\r'], ['\n下一行', [['b']]], ['\r尾声']])
    expect(draft.initialText).toBe('旧\n下一行\n尾声')
    expect(draft.update('新\n下一行\n尾声', 1)).toEqual([['新\n'], ['下一行', [['b']]], ['\n尾声']])
  })
})
