import { describe, expect, it } from 'vitest'
import type { PropertySchema } from '@topia/core/shared'
import { gridFillValue } from '../src/views/table-clipboard.js'

const prop = (type: PropertySchema['type'], fields: Partial<PropertySchema> = {}): PropertySchema =>
  ({ id: 'column', name: 'Column', type, ...fields })

describe('database range fill', () => {
  it('preserves multi-select values containing commas and skips incompatible options', () => {
    const tags = prop('multi_select', { options: [{ id: 'one', value: 'A, B', color: 'blue' }] })
    expect(gridFillValue(tags, tags, ['A, B'])).toEqual(['A, B'])
    expect(gridFillValue(tags, prop('multi_select'), ['A, B'])).toBeUndefined()
  })

  it('preserves typed ranges and only copies relations to the same collection', () => {
    const date = { start: '2026-11-01', end: '2026-11-03' }
    expect(gridFillValue(prop('date'), prop('date'), date)).toEqual(date)
    const related = (id: string) => prop('relation', {relation: {collection_id: id}})
    expect(gridFillValue(related('one'), related('one'), ['row'])).toEqual(['row'])
    expect(gridFillValue(related('one'), related('two'), ['row'])).toBeUndefined()
    expect(gridFillValue(related('one'), prop('text'), ['row'])).toBeUndefined()
  })

  it('converts compatible scalar values and skips computed destinations', () => {
    expect(gridFillValue(prop('number'), prop('text'), 0)).toBe('0')
    expect(gridFillValue(prop('text'), prop('checkbox'), 'false')).toBe(false)
    expect(gridFillValue(prop('text'), prop('number'), '中文')).toBeUndefined()
    expect(gridFillValue(prop('number'), prop('formula'), 42)).toBeUndefined()
  })
})
