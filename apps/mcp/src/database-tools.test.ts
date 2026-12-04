import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TopiaEngine } from '@topia/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handleMcpToolCall } from './tools.js'
import { getDatabase, queryDatabase, updateDatabaseRow } from './database-tools.js'

describe('database MCP handlers', () => {
  let directory: string
  let engine: TopiaEngine
  let collectionId: string
  let viewId: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'topia-database-mcp-'))
    engine = new TopiaEngine({ workspaceDir: directory })
    const { collection, view } = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block', name: 'Tasks', schema: {
        title: { id: 'title', type: 'title', name: 'Task' },
        score: { id: 'score', type: 'number', name: 'Score' },
        double: { id: 'double', type: 'formula', name: 'Double', formula: { expression: 'prop("Score") * 2' } },
        done: { id: 'done', type: 'checkbox', name: 'Done' }
      }
    })
    collectionId = collection.id
    viewId = view.id
  })

  afterEach(() => {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  })

  it('combines view and request filters, respects saved sorts and projects computed values', () => {
    engine.createDatabaseRow(collectionId, { score: 5, done: true }, 'First')
    engine.createDatabaseRow(collectionId, { score: 12, done: true }, 'Second')
    engine.createDatabaseRow(collectionId, { score: 15, done: false }, 'Third')
    engine.updateDatabaseViewFilter(viewId, { operator: 'and', filters: [{ property: 'done', operator: 'checked' }] }, null)
    engine.updateDatabaseViewSorts(viewId, [{ property: 'score', direction: 'descending' }], [])
    engine.updateDatabaseViewPropertyLayout(viewId, { kind: 'visibility', propertyId: 'score', visible: false })
    expect(getDatabase(engine, { collectionId })).toMatchObject({
      collectionId, rowCount: 3, schema: { double: { type: 'formula' } }, views: [{ id: viewId, type: 'table' }]
    })
    expect(queryDatabase(engine, { collectionId, viewId }).rows.map(r => r.properties)).toEqual([
      { title: 'Second', double: '24', done: true }, { title: 'First', double: '10', done: true }
    ])
    const result = queryDatabase(engine, { collectionId, viewId, filter: {
      operator: 'or', filters: [{ property: 'double', operator: 'gt', value: 12 }]
    }, propertyIds: ['score'] })
    expect(result.rows.map(r => r.properties)).toEqual([{ score: 12 }])
    expect(queryDatabase(engine, { collectionId, search: 'third' }).rows[0].properties.title).toBe('Third')
  })

  it('pages across tied rows and retains the returned-row count under total', () => {
    const ids = [1, 1, 1, 0].map(score => engine.createDatabaseRow(collectionId, { score }, 'tie').id)
    const args = { collectionId, sorts: [{ property: 'score', direction: 'descending' }], limit: 2, propertyIds: [] }
    const first = queryDatabase(engine, args)
    expect(first).toMatchObject({ total: 2, matchedTotal: 4, hasMore: true })
    expect(first.rows.map(row => row.properties)).toEqual([{}, {}])
    // Removing an earlier row must not shift the next page past the next tied row.
    engine.batchTrashBlocks([ids[0]])
    const second = queryDatabase(engine, { ...args, cursor: first.nextCursor })
    expect(second).toMatchObject({ total: 2, matchedTotal: 3, hasMore: false, nextCursor: null })
    expect([...first.rows, ...second.rows].map(row => row.rowId)).toEqual(ids)
    expect(queryDatabase(engine, { collectionId, search: 'absent' })).toMatchObject({
      total: 0, matchedTotal: 0, hasMore: false, nextCursor: null, rows: []
    })
  })

  it('keeps legacy query value shapes through the registered MCP handler', () => {
    engine.addDatabaseProperty(collectionId, { id: 'dates', name: 'Dates', type: 'date' })
    const target = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' }).collection
    const peer = engine.createDatabaseRow(target.id, {}, 'Related task')
    const schema = engine.createRelationProperty(collectionId, target.id, 'Peer').schema
    const relation = Object.values(schema).find(p => p.type === 'relation')!
    engine.addDatabaseProperty(collectionId, { id: 'peers', name: 'Peer count', type: 'rollup',
      rollup: { relation_property_id: relation.id, target_property_id: 'title', aggregation: 'count_all' } })
    const dates = { start: '2026-12-01', end: '2026-12-03' }
    const row = engine.createDatabaseRow(collectionId, { dates, score: 3 }, 'Native values')
    updateDatabaseRow(engine, { rowId: row.id, properties: { [relation.id]: [peer.id] } })
    expect(handleMcpToolCall(engine, 'query_database', { collectionId, search: 'Native', limit: 10 })).toMatchObject({
      collectionId, name: 'Tasks', total: 1, rows: [{ rowId: row.id, properties: {
        dates, title: 'Native values', [relation.id]: [peer.id], peers: 1, score: 3, double: '6'
      } }]
    })
  })

  it('rejects malformed queries even against an empty database', () => {
    for (const input of [
      { viewId: 'missing' }, { propertyIds: ['constructor'] }, { limit: 1.5 }, { cursor: 'missing' },
      { filters: [{ property: 'score', operator: 'checked' }] },
      { filters: [{ property: 'score', operator: 'gt', value: 'unknown' }] },
      { sorts: [{ property: 'title', direction: 'up' }] }, { sorts: [{ property: 'missing', direction: 'ascending' }] }
    ]) expect(() => queryDatabase(engine, { collectionId, ...input })).toThrow()
  })

  it('validates the whole row edit, rolls back reciprocal links, and attributes one undo step to MCP', () => {
    const row = engine.createDatabaseRow(collectionId, { score: 2 }, 'Original')
    const target = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' }).collection
    const peer = engine.createDatabaseRow(target.id)
    const schema = engine.createRelationProperty(collectionId, target.id, 'Peer').schema
    const relation = Object.values(schema).find(p => p.type === 'relation')!
    const mirror = relation.relation!.synced_property_id!
    const write = (properties: unknown) => updateDatabaseRow(engine, { rowId: row.id, properties })
    const before = engine.tx.getRecentTransactions(1)[0].id
    for (const patch of [
      { [relation.id]: [peer.id], score: 'oops' }, { [relation.id]: [row.id] }, { title: 'Changed', double: 3 },
      { missing: true }, [], null
    ]) expect(() => write(patch)).toThrow()
    expect(engine.getBlock(row.id)?.properties).toEqual(row.properties)
    expect(engine.getBlock(peer.id)?.properties).toEqual(peer.properties)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(before)

    expect(write({ [relation.id]: [peer.id], score: 2, title: 'Changed' })).toEqual({
      rowId: row.id, updated: true, changedPropertyIds: [relation.id, 'title']
    })
    const [edit, previous] = engine.tx.getRecentTransactions(2)
    expect(edit.author).toBe('mcp')
    expect(previous.id).toBe(before)
    expect(engine.getBlock(peer.id)?.properties[mirror]).toEqual([row.id])
    engine.undo()
    expect(engine.getBlock(peer.id)?.properties).toEqual(peer.properties)
    expect(engine.getBlock(row.id)?.properties).toEqual(row.properties)
    expect(write({ score: 2 })).toMatchObject({ updated: false, changedPropertyIds: [] })
    expect(() => updateDatabaseRow(engine, { rowId: target.parent_id, properties: { title: 'No' } })).toThrow()
  })
})
