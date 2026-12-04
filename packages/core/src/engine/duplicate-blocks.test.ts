import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TopiaEngine } from './workspace-service.js'
import { planDuplicateBlocks } from './duplicate-blocks.js'

let engine: TopiaEngine
let parentId: string
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'topia-duplicate-'))
  engine = new TopiaEngine({ workspaceDir: dir, inMemory: true })
  parentId = engine.getSpaces()[0].pages[0]
})
afterEach(() => {
  engine.close()
  rmSync(dir, { recursive: true, force: true })
})

function database(name: string) {
  return engine.createDatabase({ parentId, parentTable: 'block', name, inline: true })
}
function duplicate(...ids: string[]) {
  const { operations, copies } = planDuplicateBlocks(engine, ids)
  expect(operations.every(op => op.command === 'set' && op.path.length === 0 && !copies.has(op.id))).toBe(true)
  engine.commit({ operations: [...operations, ...ids.map(id => ({
    table: 'block' as const, id: parentId, command: 'listAfter' as const, path: ['content'],
    args: { id: copies.get(id)!, after: id }
  }))] })
  return (id: string) => {
    const mapped = copies.get(id)
    if (!mapped) throw new Error(`Unexpected missing copy of ${id}`)
    return mapped
  }
}

it('copies nested databases, live rows and bodies in a single reversible caller transaction', () => {
  const root = engine.createBlock({ parentId, type: 'toggle' })
  const db = engine.createDatabase({ parentId: root.id, parentTable: 'block' })
  const row = engine.createDatabaseRow(db.collection.id, {}, 'Original')
  const dead = engine.createDatabaseRow(db.collection.id)
  engine.deleteDatabaseRows(db.collection.id, [dead.id])
  const body = engine.createBlock({ parentId: row.id, type: 'file',
    properties: { source: [['topia-asset://shared']] }, format: { display_source: 'topia-asset://shared' } })
  const secondView = engine.createDatabaseView(db.collection.id, db.block.id, 'Cards', 'board')
  engine.updateDatabaseView(secondView.id, { format: { board_order: [dead.id, row.id] } })
  const source = engine.getDatabaseBundle(db.collection.id)
  const before = engine.getBlock(parentId)!.content
  const id = duplicate(root.id)
  const bundle = () => engine.getDatabaseBundle(id(db.collection.id))
  expect(bundle()!.rows.map(r => r.id)).toEqual([id(row.id)])
  expect(engine.getBlock(id(db.block.id))!.format.view_ids).toEqual([id(db.view.id), id(secondView.id)])
  expect(bundle()!.views.find(v => v.id === id(secondView.id))!.format.board_order).toEqual([id(row.id)])
  expect(bundle()!.collection.parent_id).toBe(id(db.block.id))
  expect(engine.getBlock(id(row.id))).toMatchObject({ parent_id: id(db.collection.id), content: [id(body.id)] })
  expect(engine.getBlock(id(body.id))).toMatchObject({ parent_id: id(row.id), format: body.format, properties: body.properties })
  engine.undo()
  expect(engine.getBlock(parentId)!.content).toEqual(before)
  expect(bundle()).toBeUndefined()
  for (const original of [root, db.block, row, body]) expect(engine.getBlock(id(original.id))).toBeUndefined()
  expect(engine.tx.getRecord('collection_view', id(secondView.id))).toBeUndefined()
  engine.redo()
  expect(engine.getBlock(parentId)!.content).toContain(id(root.id))
  expect(bundle()!.rows[0].content).toEqual([id(body.id)])
  engine.updateCollection(id(db.collection.id), { name: 'Copy only' })
  engine.updateDatabaseView(id(db.view.id), { name: 'Copy view' })
  engine.updateDatabaseRowProperty(id(row.id), 'title', 'Copy row')
  expect(engine.getDatabaseBundle(db.collection.id)).toEqual(source)
})

it('resolves mirrors across roots and keeps scoped schema references intact', () => {
  const a = database('A')
  const b = database('B')
  const from = engine.createDatabaseRow(a.collection.id)
  const to = engine.createDatabaseRow(b.collection.id)
  const relation = Object.values(engine.createRelationProperty(a.collection.id, b.collection.id, 'B').schema)
    .find(prop => prop.type === 'relation')!
  const mirror = relation.relation!.synced_property_id!
  engine.updateDatabaseRowProperty(from.id, relation.id, [to.id])
  const rollup = { relation_property_id: relation.id, target_property_id: 'title', aggregation: 'count' }
  engine.addDatabaseProperty(a.collection.id, { id: 'total', type: 'rollup', name: 'Total', rollup })
  const sorts = [{ property: 'total', direction: 'descending' as const }]
  engine.updateDatabaseView(a.view.id, { query: { sorts, filter: { operator: 'and', filters: [
    { operator: 'or', filters: [{ property: relation.id, operator: 'has', value: to.id }] },
    { property: 'title', operator: 'is', value: to.id }
  ] } }, format: { table_order: [from.id] } })
  const linked = engine.createLinkedDatabaseView(a.collection.id, parentId)
  const id = duplicate(linked.block.id, b.block.id, a.block.id)
  const copied = engine.getDatabaseBundle(id(a.collection.id), [id(a.view.id)])!
  expect(engine.getBlock(id(linked.block.id))!.format).toMatchObject({
    collection_id: id(a.collection.id), view_ids: [id(linked.view.id)]
  })
  expect(copied.collection.schema[relation.id].relation).toEqual({
    collection_id: id(b.collection.id), synced_property_id: mirror, dual_property: true
  })
  expect(copied.rows[0].properties[relation.id]).toEqual([id(to.id)])
  expect(engine.getBlock(id(to.id))!.properties[mirror]).toEqual([id(from.id)])
  expect(copied.collection.schema.total.rollup).toEqual(rollup)
  expect(copied.views[0]).toMatchObject({ format: { table_order: [id(from.id)] }, query: {
    sorts, filter: { filters: [
      { filters: [{ value: id(to.id) }] }, { value: to.id }
    ] }
  } })
  engine.updateDatabaseRowProperty(id(from.id), relation.id, [])
  expect(engine.getBlock(id(to.id))!.properties[mirror]).toEqual([])
  expect(engine.getBlock(to.id)!.properties[mirror]).toEqual([from.id])
})

it('keeps external links one-way and duplicates linked view settings independently', () => {
  const a = database('A')
  const b = database('B')
  const from = engine.createDatabaseRow(a.collection.id)
  const to = engine.createDatabaseRow(b.collection.id)
  const prop = Object.values(engine.createRelationProperty(a.collection.id, b.collection.id, 'B').schema)
    .find(p => p.type === 'relation')!
  engine.updateDatabaseRowProperty(from.id, prop.id, [to.id])
  const linked = engine.createLinkedDatabaseView(b.collection.id, parentId)
  const id = duplicate(a.block.id, linked.block.id)
  const db = engine.getDatabaseBundle(id(a.collection.id))!
  expect(db.collection.schema[prop.id].relation).toEqual({ collection_id: b.collection.id, dual_property: false })
  expect(db.rows[0].properties[prop.id]).toEqual([to.id])
  engine.updateDatabaseRowProperty(id(from.id), prop.id, [])
  expect(engine.getBlock(to.id)!.properties[prop.relation!.synced_property_id!]).toEqual([from.id])
  expect(engine.getBlock(id(linked.block.id))!.format).toMatchObject({
    collection_id: b.collection.id, view_ids: [id(linked.view.id)]
  })
  engine.updateDatabaseView(id(linked.view.id), { name: 'Independent' })
  expect(engine.getDatabaseBundle(b.collection.id, [linked.view.id])!.views[0].name).toBe(linked.view.name)
})

it('copies synced sources only through ownership or explicit selection and remaps page mentions', () => {
  const source = engine.createBlock({ type: 'synced_block', parentId })
  const ref = engine.createSyncedReference(source.id, parentId)
  const page = engine.createPage({ parentId, parentTable: 'block' })
  engine.updateBlockProperties(ref.id, { title: [[page.id, [['p', page.id], ['p', parentId], ['a', 'topia://' + page.id]]]] })
  const alone = duplicate(ref.id)
  expect(engine.getBlock(alone(ref.id))!.format.synced_source_id).toBe(source.id)
  const id = duplicate(ref.id, page.id, source.id)
  expect(engine.getBlock(id(ref.id))).toMatchObject({
    format: { synced_source_id: id(source.id) }, properties: {
      title: [[page.id, [['p', id(page.id)], ['p', parentId], ['a', 'topia://' + id(page.id)]]]]
    }
  })
})

it('rejects cyclic ownership through a collection before returning operations', () => {
  const db = database('Cycle')
  const row = engine.createDatabaseRow(db.collection.id)
  // Simulate a malformed legacy graph without relying on the transaction validators.
  engine.db.run('UPDATE blocks SET parent_id = ? WHERE id = ?', row.id, db.block.id)
  engine.db.run('UPDATE blocks SET content = ? WHERE id = ?', JSON.stringify([db.block.id]), row.id)
  expect(() => planDuplicateBlocks(engine, [db.block.id])).toThrow(/cycle/i)
})

it('copies self-relations and leaves stale or foreign row IDs out of the copied cells', () => {
  const db = database('Self')
  const a = engine.createDatabaseRow(db.collection.id)
  const b = engine.createDatabaseRow(db.collection.id)
  const prop = Object.values(engine.createRelationProperty(db.collection.id, db.collection.id, 'Parent').schema)
    .find(p => p.type === 'relation')!
  engine.updateDatabaseRowProperty(a.id, prop.id, [b.id, 'missing', parentId])
  const copy = engine.duplicateBlock(db.block.id)
  const clonedDb = engine.getDatabaseBundle(copy.format.collection_id!)!
  expect(clonedDb.collection.schema[prop.id].relation).toEqual({
    collection_id: clonedDb.collection.id, dual_property: false
  })
  expect(clonedDb.rows[0].properties[prop.id]).toEqual([clonedDb.rows[1].id])
  expect(engine.getBlock(a.id)!.properties[prop.id]).toEqual([b.id, 'missing', parentId])
})

it('rejects a synced reference expanding its own ancestor', () => {
  const source = engine.createBlock({ parentId, type: 'synced_block' })
  const ref = engine.createBlock({ parentId: source.id, type: 'synced_reference' })
  engine.db.run('UPDATE blocks SET format = ? WHERE id = ?', JSON.stringify({ synced_source_id: source.id }), ref.id)
  expect(() => planDuplicateBlocks(engine, [source.id])).toThrow(/cycle/i)
})

it('rewires a discontiguous selection as one group through the service entry point', () => {
  const source = engine.createBlock({ parentId, type: 'synced_block' })
  const middle = engine.createBlock({ parentId, type: 'text', afterId: source.id })
  const ref = engine.createSyncedReference(source.id, parentId, middle.id)
  const before = engine.getBlock(parentId)!.content
  const [sourceCopy, refCopy] = engine.editSelectedBlocks(parentId, [ref.id, source.id], 'duplicate')
  expect(engine.getBlock(refCopy)!.format.synced_source_id).toBe(sourceCopy)
  expect(engine.getBlock(parentId)!.content).toEqual(before.flatMap(id =>
    id === source.id ? [id, sourceCopy] : id === ref.id ? [id, refCopy] : [id]))
  engine.undo()
  expect(engine.getBlock(parentId)!.content).toEqual(before)
  engine.redo()
  expect(engine.getBlock(refCopy)!.format.synced_source_id).toBe(sourceCopy)
})
