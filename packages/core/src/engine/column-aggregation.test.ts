import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computeColumnAggregation, getColumnAggregationOptions } from '../shared.js'
import type { BlockRecord, CollectionViewRecord, PropertyType } from '../shared.js'
import { TopiaEngine } from './workspace-service.js'

function cell(value: unknown): BlockRecord {
  return { id: 'row', type: 'page', content: [], parent_table: 'collection', parent_id: 'db',
    properties: { x: value }, format: {}, alive: true, version: 1, created_time: 0, last_edited_time: 0 }
}
function calculate(type: PropertyType, values: unknown[], expectations: Record<string, string>) {
  const rows = values.map(cell)
  const schema = { x: { id: 'x', name: 'X', type } }
  for (const [id, expected] of Object.entries(expectations)) {
    expect(computeColumnAggregation(rows, 'x', id, schema), id).toBe(expected)
  }
}

describe('column calculation catalog and values', () => {
  it('distinguishes array items, unique items and filled rows', () => {
    for (const type of ['multi_select', 'relation'] as const) {
      calculate(type, [['A', 'B'], ['B'], [], ['', null], null], {
        count_all: '5', count_values: '3', count_unique_values: '2', count_empty: '3',
        count_not_empty: '2', percent_empty: '60%', percent_not_empty: '40%'
      })
    }
    calculate('files', [[{ name: 'Photo', id: 'x' }], [{ id: 'x', name: 'Photo' }, { id: 'y', name: 'Photo' }]],
      { count_values: '3', count_unique_values: '2' })
    calculate('checkbox', [true, false, null, undefined], {
      count_checked: '1', count_unchecked: '3', percent_checked: '25%', percent_unchecked: '75%'
    })
  })

  it('ignores empty and nonnumeric cells and preserves numeric zero', () => {
    calculate('number', [0, -8, '4', 3, ' ', NaN, Infinity, null, false], {
      sum: '-1', average: '-0.25', median: '1.5', min: '-8', max: '4', range: '12', count_empty: '5'
    })
    calculate('number', [4, 0, 4], { median: '4', count_unique_values: '2' })
    calculate('number', [0, '0'], { count_unique_values: '1' })
    calculate('number', Array(150000).fill(3), { min: '3', max: '3' })
  })

  it('uses civil start days and local calendar days for system timestamps', () => {
    calculate('date', ['2024-03-10T00:15+14:00', { start: '2024-03-11T23:45-08:00', end: '2024-05-01' },
      null, { start: '2024-02-30' }], {
      earliest_date: '2024-03-10', latest_date: '2024-03-11', date_range: '1 day', count_empty: '2'
    })
    calculate('date', ['2024-11-03', { start: '2024-11-03' }], { date_range: '0 days', count_unique_values: '1' })
    for (const type of ['created_time', 'last_edited_time'] as const) {
      const schema = { x: { id: 'x', name: 'X', type } }
      const rows = [new Date(2024, 2, 9, 23, 59), new Date(2024, 2, 11, 0, 1)].map(date => ({ ...cell(null), [type]: +date }))
      expect(computeColumnAggregation(rows, 'x', 'earliest_date', schema)).toBe('2024-03-09')
      expect(computeColumnAggregation(rows, 'x', 'date_range', schema)).toBe('2 days')
    }
  })

  it('reads list, checkbox and date formula results through the shared evaluator', () => {
    const calc = { id: 'f', name: 'Computed', type: 'formula' as const, formula: { expression: 'prop("X")' } }
    function run(type: PropertyType, values: unknown[], id: string) {
      return computeColumnAggregation(values.map(cell), 'f', id, { f: calc, x: { id: 'x', name: 'X', type } })
    }
    expect(run('multi_select', [['A', 'B'], [], ['B']], 'count_values')).toBe('3')
    expect(run('multi_select', [['A', 'B'], [], ['B']], 'count_unique_values')).toBe('2')
    expect(run('checkbox', [true, false, true], 'percent_checked')).toBe('67%')
    expect(run('date', [{ start: '2024-02-28' }, '2024-03-01'], 'date_range')).toBe('2 days')
  })

  it('has defined results for empty columns and ignores unknown stored calculations', () => {
    calculate('number', [], { none: '', unknown: '', count_all: '0', percent_empty: '0%', sum: '0', average: '0',
      min: '', max: '', median: '', range: '' })
    calculate('date', [null], { date_range: '', earliest_date: '', latest_date: '' })
    calculate('checkbox', [], { percent_checked: '0%', percent_unchecked: '0%' })
    const ids = (type: PropertyType) => getColumnAggregationOptions(type).map(option => option.id)
    expect(ids('text')).not.toContain('median')
    expect(ids('checkbox')).toContain('count_unchecked')
    for (const type of ['formula', 'rollup'] as const) {
      expect(ids(type)).toEqual(expect.arrayContaining(['median', 'earliest_date', 'percent_checked']))
      expect(new Set(ids(type)).size).toBe(ids(type).length)
    }
  })
})

describe('column calculation persistence', () => {
  let engine: TopiaEngine
  let dir: string, db: string, view: string, block: string
  const read = (id = view) => engine.tx.getRecord<CollectionViewRecord>('collection_view', id)!
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ln-calc-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    const created = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block', schema: {
      title: { id: 'title', type: 'title', name: 'Name' }, n: { id: 'n', type: 'number', name: 'Amount' }
    } })
    db = created.collection.id
    view = created.view.id
    block = created.block.id
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('compares only the selected column and preserves concurrent edits through undo/redo', () => {
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      let notifications = 0
      engine.subscribe(() => notifications++)
      engine.updateDatabaseViewAggregation(view, 'n', 'median', 'none')
      engine.updateDatabaseViewAggregation(view, 'n', 'median', 'median')
      expect(notifications).toBe(1)
      peer.updateDatabaseViewAggregation(view, 'n', 'max', 'median')
      expect(() => engine.updateDatabaseViewAggregation(view, 'n', 'none', 'median')).toThrow(/refresh/i)
      engine.updateDatabaseViewAggregation(view, 'n', 'none', 'max')
      expect(read().query.aggregations).not.toHaveProperty('n')
      peer.updateDatabaseViewAggregation(view, 'title', 'percent_empty', 'none')
      peer.updateDatabaseViewSorts(view, [{ property: 'title', direction: 'descending' }], [])
      engine.undo()
      expect(read().query).toMatchObject({ sorts: [{ property: 'title', direction: 'descending' }],
        aggregations: { n: 'max', title: 'percent_empty' } })
      engine.redo()
      expect(read().query.aggregations).toEqual({ title: 'percent_empty' })
    } finally { peer.close() }
  })

  it('preserves an unknown legacy value until explicitly replaced, and checks the current schema', () => {
    engine.updateDatabaseView(view, { query: { aggregations: { n: 'future_calc' } } })
    const before = read().version
    engine.updateDatabaseViewAggregation(view, 'n', 'future_calc', 'future_calc')
    expect(() => engine.updateDatabaseViewAggregation(view, 'title', 'future_calc', 'none')).toThrow()
    expect(() => engine.updateDatabaseViewAggregation(view, 'absent', 'none', 'none')).toThrow()
    expect(() => engine.updateDatabaseViewAggregation(view, 'n', 'earliest_date', 'future_calc')).toThrow()
    expect(read().version).toBe(before)
    expect(() => engine.previewDatabasePropertyConversion(db, 'n', 'text')).toThrow(/view/i)
    engine.updateDatabaseViewAggregation(view, 'n', 'none', 'future_calc')
    engine.undo()
    expect(read().query.aggregations?.n).toBe('future_calc')
  })

  it('removes and restores the mirror column calculation with a two-way relation', () => {
    const target = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' })
    const source = engine.createRelationProperty(db, target.collection.id, 'Link')
    const relation = Object.values(source.schema).find(p => p.type === 'relation')!
    const mirror = relation.relation!.synced_property_id!
    engine.updateDatabaseViewAggregation(view, relation.id, 'count_values', 'none')
    engine.updateDatabaseViewAggregation(target.view.id, mirror, 'count_unique_values', 'none')
    engine.deleteDatabaseProperty(db, relation.id)
    expect(read().query.aggregations?.[relation.id]).toBeUndefined()
    expect(read(target.view.id).query.aggregations?.[mirror]).toBeUndefined()
    engine.undo()
    expect(read().query.aggregations?.[relation.id]).toBe('count_values')
    expect(read(target.view.id).query.aggregations?.[mirror]).toBe('count_unique_values')
    expect(engine.getDatabaseBundle(target.collection.id)!.collection.schema[mirror].type).toBe('relation')
  })

  it('guards incompatible conversions; deleting the property clears only its entries across views in one undo', () => {
    const other = engine.createDatabaseView(db, block, 'Linked table', 'table').id
    engine.updateDatabaseViewAggregation(view, 'n', 'median', 'none')
    expect(() => engine.convertDatabaseProperty(db, 'n', 'text')).toThrow(/view/i)
    engine.updateDatabaseViewAggregation(view, 'n', 'count_values', 'median')
    engine.convertDatabaseProperty(db, 'n', 'text')
    expect(read().query.aggregations?.n).toBe('count_values')
    engine.updateDatabaseView(other, { query: { aggregations: { title: 'count_all', n: 'future_calc' } } })
    engine.deleteDatabaseProperty(db, 'n')
    expect(read().query.aggregations).toEqual({})
    expect(read(other).query.aggregations).toEqual({ title: 'count_all' })
    engine.undo()
    expect(read().query.aggregations?.n).toBe('count_values')
    expect(read(other).query.aggregations?.n).toBe('future_calc')
    expect(engine.getDatabaseBundle(db)!.collection.schema.n.type).toBe('text')
    engine.redo()
    expect(read(other).query.aggregations).toEqual({ title: 'count_all' })
  })
})
