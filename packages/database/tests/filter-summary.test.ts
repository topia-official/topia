import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BlockRecord, FilterCondition, FilterGroup, PropertySchema } from '@topia/core/shared'
import { FilterSummary } from '../src/components/FilterSummary.js'

const properties: PropertySchema[] = [
  { id: 'n', type: 'number', name: '分数' }, { id: 'd', type: 'date', name: '截止' },
  { id: 'c', type: 'checkbox', name: '完成' },
  { id: 'tag', type: 'select', name: '状态', options: [{ id: 'r', color: 'red', value: '跟进' }] },
  { id: 'rel', type: 'relation', name: '项目', relation: { collection_id: 'projects' } }
]
const project: BlockRecord = {
  id: 'p', parent_table: 'collection', parent_id: 'projects', type: 'page', alive: true,
  properties: { title: [['第一'], ['季度']] }, format: {}, content: [], version: 1, created_time: 0, last_edited_time: 0
}
const rule = (property: string, operator: string, value?: unknown): FilterCondition => ({ property, operator, value })
const group = (operator: FilterGroup['operator'], ...filters: FilterGroup['filters']): FilterGroup => ({ operator, filters })
const markup = (filter: FilterGroup | null | undefined) => renderToStaticMarkup(createElement(FilterSummary,
  { filter, properties, relatedRowsById: { p: project }, onEdit() {} }))
const visibleText = (html: string) => html.replace(/<[^>]+>/g, '')

describe('filter summary', () => {
  it('omits the strip when the tree contains no conditions', () => {
    for (const filter of [null, undefined, group('and'), group('or', group('and'))]) expect(markup(filter)).toBe('')
  })

  it('keeps each junction and parenthesis in order and addresses duplicate rules by their path', () => {
    const score = rule('n', 'gte', 0)
    const html = markup(group('or', score, group('and', score, group('or', rule('c', 'is', false), rule('c', 'unchecked')))))
    expect(html).toContain('aria-label="Active filters"')
    expect([...html.matchAll(/data-filter-chip="([^"]+)"/g)].map(match => match[1])).toEqual(['0', '1.0', '1.1.0', '1.1.1'])
    expect(visibleText(html)).toBe('分数 ≥ 0OR(分数 ≥ 0AND(完成 is falseOR完成 is unchecked))')
  })

  it('uses relative periods, option labels and linked page titles, retaining unresolved values', () => {
    const html = markup(group('and', rule('d', 'date_relative', 'past_week'), rule('tag', 'is_not', 'r'),
      rule('tag', 'is', '跟进'), rule('rel', 'has', 'p'), rule('rel', 'has_not', 'gone')))
    expect(visibleText(html)).toBe('截止 · Past 7 daysAND状态 is not 跟进AND状态 is 跟进AND项目 contains 第一季度AND项目 does not contain gone')
  })

  it('preserves unknown conditions and represents an empty alternative as matching all rows', () => {
    const html = markup(group('or', group('and'), group('or', rule('旧字段', 'toString', { 条件: false }), rule('d', 'date_relative', 'next_year'))))
    expect(visibleText(html)).toBe('All rowsOR(旧字段 toString {&quot;条件&quot;:false}OR截止 is relative to today next_year)')
    expect(html).toContain('data-filter-chip="1.0"')
  })
})
