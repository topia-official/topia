import { describe, expect, it } from 'vitest'
import { pastedLinkTarget } from './paste-link.js'

describe('pasting a web address over a selection', () => {
  it('retains exactly the address the user copied', () => {
    const href = 'https://example.org/中文?q=%2F&lang=zh#段落'
    expect(pastedLinkTarget(' ' + href + ' ')).toBe(href)
    expect(pastedLinkTarget('HTTP://localhost:3000/')).toBe('HTTP://localhost:3000/')
  })

  it('leaves prose, multiple paragraphs and incomplete URLs to regular paste', () => {
    for (const value of ['普通文字', '请看 https://example.org', 'https://example.org/a b',
      'https://example.org\n', 'https://example.org\u2029https://example.net',
      'https://', 'https:///path', 'http://[bad', 'https://example.org\\path',
      '/relative/path', 'javascript:void(0)', 'file:///Users/test']) {
      expect(pastedLinkTarget(value)).toBeUndefined()
    }
  })
})
