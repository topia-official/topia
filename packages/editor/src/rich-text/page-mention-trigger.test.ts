import { describe, expect, it } from 'vitest'
import { pageMentionTrigger } from '@topia/core/shared'

describe('page mention shortcuts', () => {
  it('finds Unicode and multi-word queries using code-unit offsets', () => {
    expect(pageMentionTrigger('😀请看@项目 资料')).toEqual({ prefix: '@', from: 4, query: '项目 资料' })
    expect(pageMentionTrigger('请看[[Launch Plan')).toEqual({ prefix: '[[', from: 2, query: 'Launch Plan' })
    expect(pageMentionTrigger('先记下\n+发布计划')).toEqual({ prefix: '+', from: 4, query: '发布计划' })
  })

  it('keeps email addresses, escaped markup, completed brackets and arithmetic literal', () => {
    for (const text of ['alice@example.com', 'a.b@example.com', '\\@note', '\\[[draft', '[[draft]]', '2 + 3', '+24', '@ ']) {
      expect(pageMentionTrigger(text)).toBeUndefined()
    }
  })
})
