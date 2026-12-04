import { describe, expect, it } from 'vitest'
import { pageMentionDeletionRange } from './page-mention-deletion.js'
import { richTextToDoc } from './serializer.js'

describe('inline page mention deletion', () => {
  const mention = ['p', 'target', 'Documents'] as const
  const doc = richTextToDoc([['左'], ['Doc', [[...mention], ['b']]], ['uments', [[...mention]]], ['右']])

  it('treats differently styled parts of a mention as one reference', () => {
    expect(pageMentionDeletionRange(doc, 1, 1, 'forward')).toEqual({ from: 1, to: 10 })
    expect(pageMentionDeletionRange(doc, 10, 10, 'backward')).toEqual({ from: 1, to: 10 })
    expect(pageMentionDeletionRange(doc, 4, 4, 'backward')).toEqual({ from: 1, to: 10 })
    expect(pageMentionDeletionRange(doc, 3, 7, 'forward')).toEqual({ from: 1, to: 10 })
    expect(pageMentionDeletionRange(doc, 0, 4, 'backward')).toEqual({ from: 0, to: 10 })
  })

  it('leaves surrounding text, different references and custom link labels independently editable', () => {
    expect(pageMentionDeletionRange(doc, 1, 1, 'backward')).toBeUndefined()
    expect(pageMentionDeletionRange(doc, 10, 10, 'forward')).toBeUndefined()
    const adjacent = richTextToDoc([['甲', [['p', 'a']]], ['乙', [['p', 'b']]], ['自定义链接', [['a', 'topia://target']]]])
    expect(pageMentionDeletionRange(adjacent, 1, 1, 'forward')).toEqual({ from: 1, to: 2 })
    expect(pageMentionDeletionRange(adjacent, 1, 1, 'backward')).toEqual({ from: 0, to: 1 })
    expect(pageMentionDeletionRange(adjacent, 3, 4)).toBeUndefined()
  })
})
