import { describe, expect, it } from 'vitest'
import { displayEquationSource, findInlineEquations } from './inline-equations.js'

describe('inline equations', () => {
  it('finds separate LaTeX spans in Chinese text and keeps document offsets', () => {
    const text = '面积$m^2$，体积$m^3$。'
    const spans = findInlineEquations(text)
    expect(spans.map(({ from, to, latex }) => [text.slice(from, to), latex]))
      .toEqual([['$m^2$', 'm^2'], ['$m^3$', 'm^3']])
  })

  it('leaves escaped dollars, currency, unmatched delimiters and display math alone', () => {
    expect(findInlineEquations(String.raw`\$x\$；$5 和 $10；$$m^2$$；不完整的 $x`)).toEqual([])
    expect(findInlineEquations('$m\n^2$')).toEqual([])
    expect(findInlineEquations(String.raw`$\$5$`)).toEqual([{ from: 0, to: 5, latex: String.raw`\$5` }])
  })

  it('recognizes display math with two dollars on each side and keeps inline math distinct', () => {
    expect(displayEquationSource('$$m^2$$')).toBe('m^2')
    expect(displayEquationSource('$$\nm^2\n$$')).toBe('m^2')
    expect(displayEquationSource('$m^2$')).toBeUndefined()
    expect(displayEquationSource('$$$m^2$$$')).toBeUndefined()
    expect(displayEquationSource('面积为 $$m^2$$')).toBeUndefined()
    expect(findInlineEquations('$m^2$123')).toEqual([{ from: 0, to: 5, latex: 'm^2' }])
  })
})
