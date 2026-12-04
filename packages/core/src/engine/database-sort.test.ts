import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine } from './workspace-service.js'
import { queryDatabaseRows } from './database-query.js'
import type { CollectionViewRecord, SortRule } from '../types/collection.js'
import type { BlockProperties } from '../types/block.js'

const asc = (property: string): SortRule => ({ property, direction: 'ascending' })
const desc = (property: string): SortRule => ({ property, direction: 'descending' })

describe('database view sort rules', () => {
  let engine: TopiaEngine
  let dir: string
  let db: string
  let viewId: string
  const read = () => engine.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
  const latest = () => engine.tx.getRecentTransactions(1)[0].id
  const row = (props: BlockProperties) => engine.createDatabaseRow(db, props).id
  function order(sorts: SortRule[], manual?: string[]) {
    const bundle = engine.getDatabaseBundle(db)!
    return queryDatabaseRows(bundle.rows, bundle.collection, { sorts }, bundle.relatedRowsById, manual).map(r => r.id)
  }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-view-sorts-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    const options = ['Urgent', 'Normal', 'Backlog'].map(value => ({ id: value + '-id', value, color: 'gray' }))
    const created = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      n: { id: 'n', name: 'Amount', type: 'number' }, day: { id: 'day', name: 'Day', type: 'date' },
      done: { id: 'done', name: 'Done', type: 'checkbox' }, priority: { id: 'priority', name: 'Priority', type: 'select', options },
      status: { id: 'status', name: 'State', type: 'status', options }, tags: { id: 'tags', name: 'Tags', type: 'multi_select', options },
      calc: { id: 'calc', name: 'Negated', type: 'formula', formula: { expression: 'prop("Amount") * -1' } }
    } })
    db = created.collection.id
    viewId = created.view.id
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('compares ordered expectations and undoes only sorts across independent writers', () => {
    const a = [asc('priority'), desc('n')], b = [desc('n'), asc('priority')]
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      let notifications = 0
      engine.subscribe(() => notifications++)
      engine.updateDatabaseViewSorts(viewId, a, [])
      engine.updateDatabaseViewSorts(viewId, a, a)
      expect(notifications).toBe(1)
      peer.updateDatabaseViewSorts(viewId, b, a)
      const before = latest()
      expect(() => engine.updateDatabaseViewSorts(viewId, [], a)).toThrow(/refresh/i)
      expect(latest()).toBe(before)
      engine.updateDatabaseViewSorts(viewId, [], b)
      const filter = { operator: 'and' as const, filters: [{ property: 'n', operator: 'gt', value: 0 }] }
      peer.updateDatabaseViewFilter(viewId, filter, null)
      peer.updateDatabaseView(viewId, { format: { ...read().format, card_size: 'large' } })
      engine.undo()
      expect(read()).toMatchObject({ query: { sorts: b, filter }, format: { card_size: 'large' } })
      engine.redo()
      expect(read().query.sorts ?? []).toEqual([])
      expect(read().query.filter).toEqual(filter)
    } finally { peer.close() }
  })

  it('retains unchanged historical rules but rejects new invalid, foreign and duplicate rules', () => {
    const old = { property: 'removed', direction: 'custom', legacy: true } as unknown as SortRule
    engine.updateDatabaseView(viewId, { query: { sorts: [old] } })
    const sorts = [asc('n'), old]
    engine.updateDatabaseViewSorts(viewId, sorts, [old])
    const before = latest()
    for (const candidate of [[asc('absent')], [asc('n'), desc('n')], [old,old], [{ ...old, property: 'other' }],
      [{ property: 'n', direction: 'invalid' } as SortRule]]) {
      expect(() => engine.updateDatabaseViewSorts(viewId, candidate, sorts)).toThrow()
    }
    expect(read().query.sorts).toEqual(sorts)
    expect(latest()).toBe(before)
  })

  it.each(['status', 'priority'])('uses configured %s option order, with empties last either way', property => {
    const none = row({}), backlog = row({ [property]: 'Backlog' }), urgent = row({ [property]: 'Urgent' })
    const normal = row({ [property]: 'Normal' })
    expect(order([asc(property)])).toEqual([urgent, normal, backlog, none])
    expect(order([desc(property)])).toEqual([backlog, normal, urgent, none])
    engine.updateDatabaseOption(db, property, 'Backlog-id', { action: 'move', targetId: 'Urgent-id', side: 'before' })
    expect(order([asc(property)])).toEqual([backlog, urgent, normal, none])
  })

  it('compares multi-select sets by their configured ranks, independent of selection order', () => {
    const none = row({ tags: [] }), low = row({ tags: ['Backlog'] }), high = row({ tags: ['Urgent'] })
    const both = row({ tags: ['Backlog', 'Urgent'] }), same = row({ tags: ['Urgent', 'Backlog'] })
    const mid = row({ tags: ['Normal'] })
    expect(order([asc('tags')])).toEqual([high, both, same, mid, low, none])
    expect(order([desc('tags')])).toEqual([low, mid, both, same, high, none])
  })

  it('sorts normalized numbers and date starts, keeping blanks last in both directions', () => {
    const empty = row({ day: { start: '' }, n: null })
    const early = row({ day: { start: '2026-11-30T08:00+08:00' }, n: '-12' })
    const late = row({ day: '2026-11-30T01:00Z', n: 0 })
    const last = row({ day: '2026-12-01', n: 10 })
    for (const property of ['day', 'n']) {
      expect(order([asc(property)])).toEqual([early, late, last, empty])
      expect(order([desc(property)])).toEqual([last, late, early, empty])
    }
  })

  it('uses checkbox and computed values, then preserves incoming/manual order on complete ties', () => {
    const missing = row({ n: 2 }), no = row({ done: false, n: 2 })
    const yes = row({ done: true, n: 10 }), high = row({ done: false, n: 9 })
    const manual = [no, missing, yes, high]
    expect(order([asc('done'), asc('calc')], manual)).toEqual([high, no, missing, yes])
    expect(order([desc('done'), desc('calc')], manual)).toEqual([yes, no, missing, high])
    const bundle = engine.getDatabaseBundle(db)!
    expect(queryDatabaseRows([...bundle.rows].reverse(), bundle.collection, { sorts: [asc('done'), asc('calc')] })
      .map(r => r.id)).toEqual([high, no, missing, yes])
  })
})
