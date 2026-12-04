import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CalculateMenu } from '../src/views/CalculateMenu.js'

const property = { id: 'score', name: '分数', type: 'number' } as const
function markup(variant: 'footer' | 'header', current: string, result?: string | number) {
  return renderToStaticMarkup(createElement(CalculateMenu, { variant, current, property, result, onApply: async () => {} }))
}

describe('Calculate entry points', () => {
  it('exposes a named menu button at each entry point without a hidden duplicate menu', () => {
    for (const variant of ['header', 'footer'] as const) {
      const html = markup(variant, 'none')
      expect(html).toContain('aria-label="Calculate 分数"')
      expect(html).toContain('aria-haspopup="menu"')
      expect(html).toContain('aria-expanded="false"')
      expect(html).toContain('data-calculate-trigger="' + variant + '"')
      expect(html).not.toContain('role="menuitemradio"')
    }
  })
  it('renders the selected footer label and zero without recomputing or losing the result', () => {
    const html = markup('footer', 'median', 0)
    expect(html).toContain('>Median<')
    expect(html).toContain('data-calculate-result=""')
    expect(html).toContain('>0<')
    expect(markup('header', 'median', 0)).not.toContain('data-calculate-result')
    expect(markup('footer', 'none', 'old value')).not.toContain('old value')
  })
})
