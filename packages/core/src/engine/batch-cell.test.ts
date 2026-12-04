import { describe, expect, it } from 'vitest'
import type { PropertySchema, PropertyType } from '../types/collection.js'
import { normalizeBatchCell } from './batch-cell.js'

const schema = (type: PropertyType): PropertySchema => ({
  id: 'column', name: 'Column', type, options: [{ id: 'a', value: '选项', color: 'gray' }]
})

describe('table batch cell values', () => {
  it('preserves text whitespace and normalizes checkbox, tags and date ranges', () => {
    expect(normalizeBatchCell(schema('text'), '  001 ')).toBe('  001 ')
    expect(normalizeBatchCell(schema('checkbox'), 'false')).toBe(false)
    expect(normalizeBatchCell(schema('checkbox'), 'YES')).toBe(true)
    expect(normalizeBatchCell(schema('multi_select'), ['选项', '选项'])).toEqual(['选项'])
    expect(normalizeBatchCell(schema('files'), null)).toEqual([])
    expect(normalizeBatchCell(schema('date'), '2024-02-29')).toEqual({ start: '2024-02-29' })
    const timed = { start: '2026-07-01T10:00:00+08:00', end: '2026-07-01T03:00:00Z' }
    expect(normalizeBatchCell(schema('date'), timed)).toEqual(timed)
    const range = { start: '2024-02-29', end: '2024-03-01' }
    expect(normalizeBatchCell(schema('date'), range)).toEqual(range)
  })

  it('rejects malformed values and writes to computed or action properties', () => {
    const cases: Array<[PropertyType, unknown]> = [
      ['number', Infinity], ['number', []], ['checkbox', 'perhaps'], ['date', '2026-02-29'],
      ['date', { start: '2024-03-01', end: '2024-02-29' }], ['title', {}],
      ['multi_select', ['选项', 'missing']], ['files', ['unresolved']], ['relation', 'display name'],
      ['formula', null], ['rollup', null], ['unique_id', null], ['button', null],
      ['created_time', null], ['last_edited_time', null]
    ]
    for (const [type, value] of cases) {
      expect(() => normalizeBatchCell(schema(type), value)).toThrow()
    }
  })
})
