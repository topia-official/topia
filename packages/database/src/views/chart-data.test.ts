import { expect, it } from 'vitest'
import type { BlockProperties, BlockRecord, PropertySchema } from '@topia/core/shared'
import { buildChartData, chartConfiguration, chartScale, layoutChartMarks } from './chart-data.js'

const schema: Record<string, PropertySchema> = {
  title: { id: 'title', name: 'Name', type: 'title' },
  score: { id: 'score', name: 'Score', type: 'number' },
  doubled: { id: 'doubled', name: 'Double', type: 'formula', formula: { expression: 'prop("Score") * 2' } },
  date: { id: 'date', name: 'Date', type: 'date' },
  tags: { id: 'tags', name: 'Tags', type: 'multi_select', options: [
    { id: 'first', value: 'First', color: 'blue' }, { id: 'next', value: 'Next', color: 'green' }, { id: 'empty', value: 'Unused', color: 'gray' }
  ] }
}

function row(id: string, properties: BlockProperties): BlockRecord {
  return { id, type: 'page', parent_table: 'collection', parent_id: 'records', alive: true, version: 1,
    created_time: 0, last_edited_time: 0, content: [], format: {}, properties }
}

it('groups dates in natural order and averages valid numbers without treating blank cells as zero', () => {
  const rows = [
    row('august', { date: { start: '2028-08-01' }, score: 0 }),
    row('first', { date: { start: '2028-07-25T11:00+08:00' }, score: -8 }),
    row('missing', { date: { start: '2028-07-19' } }),
    row('second', { date: { start: '2028-07-18' }, score: 4 })
  ]
  const settings = chartConfiguration(schema, { chart_group_by: 'date', chart_date_unit: 'month', chart_metric_kind: 'average', chart_metric_prop: 'score' })
  const data = buildChartData(rows, schema, settings)
  expect(data.points.map(point => [point.key, point.value, point.entries.length])).toEqual([
    ['date:2028-07', -2, 3], ['date:2028-08', 0, 1]
  ])
  expect(data.entries.find(entry => entry.row.id === 'missing')?.measure).toBeNull()
  expect(data.aggregate).toBeCloseTo(-4 / 3)
  const scale = chartScale(data.points)
  expect(scale.position(-2)).toBe(0)
  expect(scale.position(0)).toBe(1)
  const wide = chartScale([{ ...data.points[0], value: -Number.MAX_VALUE }, { ...data.points[1], value: Number.MAX_VALUE }])
  expect(wide.position(0)).toBe(0.5)
  expect(wide.ticks.every(Number.isFinite)).toBe(true)
})

it('measures formula results and keeps stable group identities when hiding and sorting categories', () => {
  const settings = chartConfiguration(schema, { chart_group_by: 'tags', chart_metric_kind: 'sum', chart_metric_prop: 'doubled',
    chart_hidden_categories: ['option:next'], chart_show_empty: true, chart_sort: 'value_desc' })
  const data = buildChartData([
    row('one', { tags: ['First', 'First', 'Next'], score: 5 }), row('two', { tags: ['Next'], score: 15 })
  ], schema, settings)
  expect(data.categories.map(point => [point.key, point.value, point.entries.length])).toEqual([
    ['option:next', 40, 2], ['option:first', 10, 1], ['option:empty', null, 0]
  ])
  expect(data.points.map(point => point.key)).toEqual(['option:first', 'option:empty'])
  expect(data.aggregate).toBe(40)
  expect(data.visibleAggregate).toBe(10)
})

it('splits a category without duplicating its record totals and stacks positive and negative measures independently', () => {
  const rows = [row('overlap', { date: '2028-07-01', tags: ['First', 'Next', 'Next'], score: 5 }),
    row('negative', { date: '2028-07-02', tags: ['Unused'], score: -9 }),
    row('later', { date: '2028-08-01', tags: ['Next'], score: 3 })]
  const format = { chart_group_by: 'date', chart_series_by: 'tags', chart_metric_kind: 'sum', chart_metric_prop: 'score' } as const
  const data = buildChartData(rows, schema, chartConfiguration(schema, format))
  expect(data.overlappingSeries).toBe(true)
  expect(data.points.map(point => [point.key, point.value])).toEqual([['date:2028-07', -4], ['date:2028-08', 3]])
  expect(data.seriesPoints.map(point => [point.category, point.series, point.value, point.entries.map(entry => entry.row.id)])).toEqual([
    ['date:2028-07', 'option:first', 5, ['overlap']], ['date:2028-07', 'option:next', 5, ['overlap']],
    ['date:2028-07', 'option:empty', -9, ['negative']], ['date:2028-08', 'option:next', 3, ['later']]
  ])
  const layout = layoutChartMarks(data.points, data.seriesPoints, data.visibleSeries, true)
  expect(layout.stacked).toBe(true)
  expect(layout.marks.map(mark => [mark.index, mark.start, mark.end])).toEqual([[0, 0, 5], [0, 5, 10], [0, 0, -9], [1, 0, 3]])
  const scale = chartScale(layout.marks.map(mark => ({ value: mark.end })))
  expect(scale.position(10)).toBe(1)
  expect(scale.position(-9)).toBe(0)
  const hidden = buildChartData(rows, schema, chartConfiguration(schema, { ...format, chart_hidden_series: ['option:next'] }))
  expect(hidden.visibleSeries.map(item => item.key)).toEqual(['option:first', 'option:empty'])
  expect(hidden.points.map(point => point.value)).toEqual([-4, null])
  expect(hidden.aggregate).toBe(-1)
  expect(hidden.visibleAggregate).toBe(-4)
})
