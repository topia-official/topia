import { describe, expect, it } from 'vitest'
import type { FilterCondition, PropertySchema } from '@topia/core/shared'
import { defaultFilterCondition, isCompleteFilterCondition } from '../src/components/FilterRuleEditor.js'

const properties: PropertySchema[] = [
  { id: 'n', name: 'Score', type: 'number' }, { id: 'd', name: 'Due', type: 'date' },
  { id: 'c', name: 'Complete', type: 'checkbox' }, { id: 'people', name: 'Contacts', type: 'relation' }
]
const complete = (condition: FilterCondition) => isCompleteFilterCondition(condition, properties)

describe('filter operands', () => {
  it('requires an explicit number, including zero', () => {
    const condition = defaultFilterCondition(properties[0]!)
    for (const value of [0, -2.5, '0']) expect(complete({ ...condition, value })).toBe(true)
    for (const value of [null, '', ' ', NaN, undefined]) expect(complete({ ...condition, value })).toBe(false)
  })
  it('distinguishes civil days from relative periods', () => {
    const condition = defaultFilterCondition(properties[1]!)
    expect(complete({ ...condition, value: '2028-02-29' })).toBe(true)
    expect(complete({ ...condition, value: '2026-02-29' })).toBe(false)
    expect(complete({ ...condition, operator: 'date_relative', value: 'tomorrow' })).toBe(true)
    expect(complete({ ...condition, operator: 'date_relative', value: 'toString' })).toBe(false)
  })
  it('can immediately preview checkboxes and waits for the user to choose a linked row', () => {
    expect(complete(defaultFilterCondition(properties[2]!))).toBe(true)
    expect(complete(defaultFilterCondition(properties[3]!))).toBe(false)
    expect(complete({ property: 'people', operator: 'has', value: 'a-row' })).toBe(true)
  })
  it('preserves opaque conditions when changing a sibling rule', () => {
    expect(complete({ property: 'removed', operator: 'unknown' })).toBe(true)
    expect(complete({ property: 'd', operator: 'external', value: { start: '2028-02-29' } })).toBe(true)
  })
})
