import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TopiaEngine } from './workspace-service.js'
import { queryDatabaseRows } from './database-query.js'
import type { CollectionViewRecord, FilterCondition, FilterGroup } from '../types/collection.js'

const rule = (property: string, operator: string, value?: unknown): FilterCondition =>
  value === undefined ? { property, operator } : { property, operator, value }
const and = (...filters: FilterGroup['filters']): FilterGroup => ({ operator: 'and', filters })

describe('database filters', () => {
  let dir: string
  let engine: TopiaEngine
  let db: string
  let viewId: string
  const view = () => engine.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
  const latest = () => engine.tx.getRecentTransactions(1)[0].id
  function matches(condition: FilterCondition) {
    const bundle = engine.getDatabaseBundle(db)!
    return queryDatabaseRows(bundle.rows, bundle.collection, { filter: and(condition) }).map(row => row.id)
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-filter-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    const created = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block', schema: {
        title: { id: 'title', name: 'Name', type: 'title' }, n: { id: 'n', name: 'N', type: 'number' },
        text: { id: 'text', name: 'Notes', type: 'text' }, day: { id: 'day', name: 'Date', type: 'date' },
        tags: { id: 'tags', name: 'Tags', type: 'multi_select', options: [{ id: 'a', value: 'Alpha', color: 'gray' }] },
        created: { id: 'created', name: 'Created', type: 'created_time' },
        edited: { id: 'edited', name: 'Edited', type: 'last_edited_time' }
      }
    })
    db = created.collection.id
    viewId = created.view.id
  })
  afterEach(() => {
    vi.useRealTimers()
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('compares and swaps only the filter, preserving newer sort/format changes through undo and redo', () => {
    const a = and(rule('n', 'gt', 0))
    const b = and({ operator: 'or', filters: [rule('text', 'starts_with', 'one'), rule('tags', 'has', 'Alpha')] }, ...a.filters)
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      let notifications = 0
      engine.subscribe(() => notifications++)
      engine.updateDatabaseViewFilter(viewId, a, null)
      const first = latest()
      engine.updateDatabaseViewFilter(viewId, a, a)
      expect(latest()).toBe(first)
      expect(notifications).toBe(1)
      peer.updateDatabaseViewFilter(viewId, b, a)
      const changed = latest()
      expect(() => engine.updateDatabaseViewFilter(viewId, null, a)).toThrow(/refresh/i)
      expect(latest()).toBe(changed)
      // Key order in equivalent payload objects is irrelevant to the expectation.
      engine.updateDatabaseViewFilter(viewId, null, { filters: b.filters, operator: 'and' })
      expect(view().query).not.toHaveProperty('filter')
      const sorts = [{ property: 'title', direction: 'descending' as const }]
      peer.updateDatabaseView(viewId, { query: { ...view().query, sorts }, format: { card_size: 'large' } })
      engine.undo()
      expect(view()).toMatchObject({ query: { filter: b, sorts }, format: { card_size: 'large' } })
      engine.redo()
      expect(view().query.filter).toBeUndefined()
      expect(view().query.sorts).toEqual(sorts)
      expect(view().format.card_size).toBe('large')
    } finally { peer.close() }
  })

  it('retains historical opaque leaves, but cannot add a copy or edit one into an invalid rule', () => {
    const historical = rule('removed-column', 'v1_custom', { payload: [1, 2] })
    const old = and({ operator: 'or', filters: [historical] })
    engine.updateDatabaseView(viewId, { query: { filter: old } })
    const valid = and(...old.filters, rule('title', 'ends_with', 'x'))
    engine.updateDatabaseViewFilter(viewId, valid, old)
    expect(view().query.filter).toEqual(valid)
    const before = latest()
    for (const extra of [historical, rule('n', 'v1_custom', 1), rule('absent', 'is_empty'),
      rule('text', 'date_relative', 'today'), rule('day', 'date_relative', 'last_year'),
      rule('day', 'date_on', '2026-02-30'), rule('n', 'lt', null), rule('tags', 'has', 'unknown')]) {
      expect(() => engine.updateDatabaseViewFilter(viewId, and(...valid.filters, extra), valid)).toThrow()
    }
    expect(latest()).toBe(before)
    expect(view().query.filter).toEqual(valid)
  })

  it('validates the owner of relation operands and rejects missing or deleted views', () => {
    const target = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' })
    const relation = Object.values(engine.createRelationProperty(db, target.collection.id, 'Links', false).schema)
      .find(property => property.type === 'relation')!
    const linked = engine.createDatabaseRow(target.collection.id)
    const foreign = engine.createDatabaseRow(db)
    expect(() => engine.updateDatabaseViewFilter(viewId, and(rule(relation.id, 'has', foreign.id)), null)).toThrow()
    engine.updateDatabaseViewFilter(viewId, and(rule(relation.id, 'has', linked.id)), null)
    expect(() => engine.updateDatabaseViewFilter('missing', null, null)).toThrow()
    engine.commit({ operations: [{ table: 'collection_view', id: viewId, path: ['alive'], command: 'set', args: false }] })
    expect(() => engine.updateDatabaseViewFilter(viewId, null, view().query.filter!)).toThrow()
  })

  it('matches only real numbers in inequalities and distinguishes exact membership from substring matches', () => {
    const empty = engine.createDatabaseRow(db, { n: null, tags: [] }, 'Empty')
    const zero = engine.createDatabaseRow(db, { n: 0, tags: ['Alpha'], text: 'MIXed Case' }, 'Another')
    const negative = engine.createDatabaseRow(db, { n: -1, tags: ['Alphabet'] })
    expect(matches(rule('n', 'lte', 0))).toEqual([zero.id, negative.id])
    expect(matches(rule('n', 'gt', null))).toEqual([])
    expect(matches(rule('text', 'starts_with', 'mix'))).toEqual([zero.id])
    expect(matches(rule('text', 'ends_with', 'CASE'))).toEqual([zero.id])
    expect(matches(rule('tags', 'has', 'Alpha'))).toEqual([zero.id])
    expect(matches(rule('tags', 'has_not', 'Alpha'))).toEqual([empty.id, negative.id])
    expect(matches(rule('tags', 'contains', 'alpha'))).toEqual([zero.id, negative.id])
  })

  it('uses the written start day for ISO date values, ignoring end, clock and UTC rollover', () => {
    const before = engine.createDatabaseRow(db, { day: '2026-03-10' }).id
    const on = engine.createDatabaseRow(db, { day: { start: '2026-03-11T23:59:00-10:00', end: '2026-03-20' } }).id
    const after = engine.createDatabaseRow(db, { day: { start: '2026-03-12T00:00:00+14:00' } }).id
    engine.createDatabaseRow(db, { day: null })
    for (const [operator, ids] of [
      ['date_on', [on]], ['date_before', [before]], ['date_after', [after]],
      ['date_on_or_before', [before, on]], ['date_on_or_after', [on, after]], ['is', [on]]
    ] as const) expect(matches(rule('day', operator, '2026-03-11'))).toEqual(ids)
  })

  it('anchors relative periods to local today across midnight and includes exactly seven civil days', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 2, 10, 23, 58))
    const days = ['04', '05', '10', '11', '12', '17', '18']
    const ids = days.map(d => engine.createDatabaseRow(db, { day: '2026-03-' + d }).id)
    vi.setSystemTime(new Date(2026, 2, 11, 0, 2))
    engine.updateDatabaseRowProperty(ids[3], 'text', 'edited after midnight')
    for (const [period, indices] of [
      ['today', [3]], ['yesterday', [2]], ['tomorrow', [4]], ['past_week', [1, 2, 3]], ['next_week', [3, 4, 5]]
    ] as const) expect(matches(rule('day', 'date_relative', period))).toEqual(indices.map(i => ids[i]))
    expect(matches(rule('created', 'date_relative', 'yesterday'))).toEqual(ids)
    expect(matches(rule('edited', 'date_on', '2026-03-11'))).toEqual([ids[3]])
    expect(matches(rule('created', 'date_before', '2026-03-11'))).toEqual(ids)
    vi.setSystemTime(new Date(2026, 2, 12, 0, 1))
    expect(matches(rule('day', 'date_relative', 'today'))).toEqual([ids[4]])
  })

  it('accepts typed rules for computed dates and booleans and uses the computed value', () => {
    engine.addDatabaseProperty(db, { id: 'calculated', type: 'formula', name: 'Calculated',
      formula: { expression: 'prop("Notes")' } })
    engine.addDatabaseProperty(db, { id: 'positive', type: 'formula', name: 'Positive',
      formula: { expression: 'prop("N") > 0' } })
    const row = engine.createDatabaseRow(db, { text: '2026-03-11', n: 2 })
    const query = and(rule('calculated', 'date_on', '2026-03-11'), rule('positive', 'checked'))
    engine.updateDatabaseViewFilter(viewId, query, null)
    const bundle = engine.getDatabaseBundle(db)!
    expect(queryDatabaseRows(bundle.rows, bundle.collection, view().query).map(item => item.id)).toEqual([row.id])
  })

  it('blocks conversions that invalidate typed operators while keeping compatible string filters', () => {
    for (const condition of [rule('day', 'date_relative', 'past_week'), rule('day', 'date_on_or_before', '2026-03-11'),
      rule('tags', 'has_not', 'Alpha'), rule('text', 'ends_with', 'abc')]) {
      engine.updateDatabaseViewFilter(viewId, and({ operator: 'or', filters: [condition] }), view().query.filter ?? null)
      expect(() => engine.convertDatabaseProperty(db, condition.property, 'number')).toThrow(/filter/i)
    }
    engine.convertDatabaseProperty(db, 'text', 'url')
    expect(view().query.filter?.filters).toHaveLength(1)
  })
})
