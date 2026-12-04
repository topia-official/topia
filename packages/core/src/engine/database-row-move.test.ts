import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getDatabaseDependencies, getDatabaseSubItems, TopiaEngine, type PropertySchema } from '../index.js'

function fixture(run: (engine: TopiaEngine) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'topia-row-move-'))
  const engine = new TopiaEngine({ workspaceDir: directory })
  try { run(engine) } finally {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

it('moves record identity and body, maps compatible properties, and undoes the move in one transaction', () => fixture(engine => {
  const parentId = engine.getSpaces()[0].id
  const title: PropertySchema = { id: 'title', name: 'Name', type: 'title' }
  const source = engine.createDatabase({ parentId, parentTable: 'space', name: 'Inbox', schema: {
    title, notes: { id: 'notes', type: 'text', name: 'Notes' }, due: { id: 'due', type: 'date', name: 'Due' },
    state: { id: 'state', type: 'select', name: 'State', options: [{ id: 'queued', value: 'Queued', color: 'gray' }] },
    legacy: { id: 'legacy', type: 'text', name: 'Legacy' }
  } })
  const target = engine.createDatabase({ parentId, parentTable: 'space', name: 'Archive', schema: {
    title, remark: { id: 'remark', type: 'text', name: 'notes' }, finish: { id: 'finish', type: 'date', name: 'Due' },
    stage: { id: 'stage', type: 'select', name: 'State', options: [{ id: 'done', value: 'Done', color: 'green' }] },
    code: { id: 'code', type: 'unique_id', name: 'Reference', unique_id: { prefix: 'ARC' } }
  } })
  const due = { start: '2028-12-10T16:00+08:00', end: '2028-12-11T09:00+08:00', time_zone: 'Asia/Shanghai' }
  const row = engine.createDatabaseRow(source.collection.id, { notes: 'Reference notes', state: 'Queued', due, legacy: 'Old system' }, 'Prepare release')
  const body = engine.createBlock({ parentId: row.id, type: 'text', title: 'A body retained during record moves' })
  const old = engine.getBlock(row.id)!
  const preview = engine.previewDatabaseRowMove(source.collection.id, [row.id], target.collection.id)
  expect(preview).toMatchObject({ recordCount: 1, unmatchedProperties: ['Legacy'], detachedLinks: 0 })
  engine.moveDatabaseRows(source.collection.id, [row.id], target.collection.id, preview.token)
  expect(engine.getDatabaseBundle(source.collection.id)?.rows).toHaveLength(0)
  expect(engine.getBlock(row.id)).toMatchObject({ parent_id: target.collection.id, content: [body.id] })
  expect(engine.getBlock(row.id)?.properties).toEqual({ title: old.properties.title, remark: 'Reference notes', finish: due, stage: 'Queued', code: 'ARC-1' })
  expect(engine.getBlock(body.id)?.parent_id).toBe(row.id)
  expect(engine.search('retained').some(hit => hit.blockId === body.id && hit.pageId === row.id)).toBe(true)
  expect(engine.getDatabaseBundle(target.collection.id)?.collection.schema.stage.options?.map(choice => choice.value)).toEqual(['Done', 'Queued'])
  engine.undo()
  expect(engine.getBlock(row.id)).toMatchObject({ parent_id: source.collection.id, properties: old.properties })
  expect(engine.getDatabaseBundle(target.collection.id)?.collection.schema.stage.options?.map(choice => choice.value)).toEqual(['Done'])
  engine.redo()
  expect(engine.getBlock(row.id)?.parent_id).toBe(target.collection.id)
}))

it('moves sub-items and their internal dependencies and remaps compatible relation back-links', () => fixture(engine => {
  const parentId = engine.getSpaces()[0].id
  const source = engine.createDatabase({ parentId, parentTable: 'space', name: 'Tasks' })
  const target = engine.createDatabase({ parentId, parentTable: 'space', name: 'Completed tasks' })
  const projects = engine.createDatabase({ parentId, parentTable: 'space', name: 'Projects' })
  const src = () => engine.getDatabaseBundle(source.collection.id)!.collection
  const dst = () => engine.getDatabaseBundle(target.collection.id)!.collection
  const relation = (collection: typeof source.collection, name: string) => Object.values(collection.schema).find(field => field.name === name)!
  const from = engine.createRelationProperty(source.collection.id, projects.collection.id, 'Project', true)
  const to = engine.createRelationProperty(target.collection.id, projects.collection.id, 'Project', true)
  const oldLink = relation(from, 'Project')
  const newLink = relation(to, 'Project')
  engine.setDatabaseSubItems(source.collection.id, true)
  engine.setDatabaseDependencies(source.collection.id, true)
  const phase = engine.createDatabaseRow(source.collection.id, {}, 'Release phase')
  const child = engine.createDatabaseRowForView(source.view.id, { parentRowId: phase.id })
  const outside = engine.createDatabaseRow(source.collection.id, {}, 'Outside phase')
  const project = engine.createDatabaseRow(projects.collection.id)
  const oldDependencies = getDatabaseDependencies(src())!
  engine.setDatabaseRelationLink(child.id, oldDependencies.predecessor_property, phase.id, true)
  engine.setDatabaseRelationLink(outside.id, oldDependencies.predecessor_property, child.id, true)
  engine.setDatabaseRelationLink(phase.id, oldLink.id, project.id, true)
  const preview = engine.previewDatabaseRowMove(source.collection.id, [phase.id, child.id], target.collection.id)
  expect(preview).toMatchObject({ recordCount: 2, detachedLinks: 2 })
  engine.moveDatabaseRows(source.collection.id, [phase.id, child.id], target.collection.id, preview.token)
  const newHierarchy = getDatabaseSubItems(dst())!
  const newDependencies = getDatabaseDependencies(dst())!
  expect(newHierarchy.enabled).toBe(true)
  expect(engine.getBlock(child.id)?.properties[newHierarchy.parent_property]).toEqual([phase.id])
  expect(engine.getBlock(child.id)?.properties[newDependencies.predecessor_property]).toEqual([phase.id])
  expect(engine.getBlock(outside.id)?.properties[oldDependencies.predecessor_property]).toEqual([])
  expect(engine.getBlock(phase.id)?.properties[newLink.id]).toEqual([project.id])
  expect(engine.getBlock(project.id)?.properties[oldLink.relation!.synced_property_id!]).toEqual([])
  expect(engine.getBlock(project.id)?.properties[newLink.relation!.synced_property_id!]).toEqual([phase.id])
  engine.undo()
  expect(getDatabaseSubItems(dst())).toBeUndefined()
  expect(engine.getBlock(child.id)?.parent_id).toBe(source.collection.id)
  expect(engine.getBlock(outside.id)?.properties[oldDependencies.predecessor_property]).toEqual([child.id])
  expect(engine.getBlock(project.id)?.properties[oldLink.relation!.synced_property_id!]).toEqual([phase.id])
}))

it('rejects a destination inside a moving page, and requires re-review after a changed preview', () => fixture(engine => {
  const parentId = engine.getSpaces()[0].id
  const source = engine.createDatabase({ parentId, parentTable: 'space', name: 'Source' })
  const row = engine.createDatabaseRow(source.collection.id, {}, 'Parent record')
  const nested = engine.createDatabase({ parentId: row.id, parentTable: 'block', name: 'Nested', inline: true })
  expect(() => engine.previewDatabaseRowMove(source.collection.id, [row.id], nested.collection.id)).toThrow(/contains/)
  const target = engine.createDatabase({ parentId, parentTable: 'space', name: 'Target' })
  const preview = engine.previewDatabaseRowMove(source.collection.id, [row.id], target.collection.id)
  engine.updateDatabaseRowProperty(row.id, 'title', 'New title')
  const prior = engine.getRecentTransactions(1)[0].id
  expect(() => engine.moveDatabaseRows(source.collection.id, [row.id], target.collection.id, preview.token)).toThrow(/Review the move again/)
  expect(engine.getBlock(row.id)?.parent_id).toBe(source.collection.id)
  expect(engine.getRecentTransactions(1)[0].id).toBe(prior)
}))
