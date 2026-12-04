import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getDatabaseSubItems, getSubItemDisplay, getViewPropertyLayout, TopiaEngine } from '../index.js'

function fixture(run: (engine: TopiaEngine) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'topia-sub-items-'))
  const engine = new TopiaEngine({ workspaceDir: directory })
  try { run(engine) } finally {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

it('creates and reparents sub-items atomically and rejects cycles and foreign parents', () => fixture(engine => {
  const space = engine.getSpaces()[0]
  const { collection, view } = engine.createDatabase({ parentTable: 'space', parentId: space.id, name: 'Tasks' })
  engine.setDatabaseSubItems(collection.id, true)
  const bundle = () => engine.getDatabaseBundle(collection.id)!
  const config = getDatabaseSubItems(bundle().collection)!
  const { parent_property: parentProperty, children_property: childrenProperty } = config
  expect(config.enabled).toBe(true)
  expect(getViewPropertyLayout(bundle().collection.schema, view).filter(column => column.visible).map(column => column.property))
    .toEqual(['title'])
  const parent = engine.createDatabaseRow(collection.id, {}, 'Parent')
  const target = engine.createDatabaseRow(collection.id, {}, 'Other parent')
  engine.updateDatabaseSubItemView(view.id, { kind: 'collapse', rowId: parent.id, collapsed: true })
  const child = engine.createDatabaseRowForView(view.id, { parentRowId: parent.id })
  expect(child.properties[parentProperty]).toEqual([parent.id])
  expect(engine.getBlock(parent.id)?.properties[childrenProperty]).toEqual([child.id])
  expect(bundle().views[0].format.sub_items_collapsed).toEqual([])
  engine.undo()
  expect(engine.getBlock(child.id)).toBeUndefined()
  expect(bundle().views[0].format.sub_items_collapsed).toEqual([parent.id])
  engine.redo()
  engine.setDatabaseRelationLink(target.id, childrenProperty, child.id, true)
  expect(engine.getBlock(parent.id)?.properties[childrenProperty]).toEqual([])
  expect(engine.getBlock(child.id)?.properties[parentProperty]).toEqual([target.id])
  expect(() => engine.setDatabaseRelationLink(child.id, childrenProperty, target.id, true)).toThrow(/descendants/)
  expect(() => engine.updateDatabaseRowProperty(child.id, parentProperty, [target.id, parent.id])).toThrow(/one parent/)
  const foreign = engine.createDatabase({ parentTable: 'space', parentId: space.id, name: 'Other' })
  const outsider = engine.createDatabaseRow(foreign.collection.id)
  const count = bundle().rows.length
  expect(() => engine.createDatabaseRowForView(view.id, { parentRowId: outsider.id })).toThrow(/same database|in this database/)
  expect(bundle().rows.length).toBe(count)
  engine.setDatabaseSubItems(collection.id, false)
  engine.setDatabaseSubItems(collection.id, true)
  expect(getDatabaseSubItems(bundle().collection)?.parent_property).toBe(parentProperty)
  expect(engine.getBlock(child.id)?.properties[parentProperty]).toEqual([target.id])
}))

it('duplicates and trashes whole branches and restores only records included in the trash action', () => fixture(engine => {
  const space = engine.getSpaces()[0]
  const { collection, view } = engine.createDatabase({ parentTable: 'space', parentId: space.id, name: 'Project' })
  engine.setDatabaseSubItems(collection.id, true)
  const { parent_property: parentProperty, children_property: childrenProperty } =
    getDatabaseSubItems(engine.getDatabaseBundle(collection.id)!.collection)!
  const parent = engine.createDatabaseRow(collection.id, {}, 'Release')
  const child = engine.createDatabaseRowForView(view.id, { parentRowId: parent.id })
  const grandchild = engine.createDatabaseRowForView(view.id, { parentRowId: child.id })
  const unrelatedTrash = engine.createDatabaseRowForView(view.id, { parentRowId: parent.id })
  engine.batchTrashBlocks([unrelatedTrash.id])
  const [copy] = engine.duplicateDatabaseRows(collection.id, [parent.id], view.id)
  const [childCopyId] = copy.properties[childrenProperty] as string[]
  const childCopy = engine.getBlock(childCopyId)!
  const [grandchildCopyId] = childCopy.properties[childrenProperty] as string[]
  expect(childCopy.properties[parentProperty]).toEqual([copy.id])
  expect(childCopyId).not.toBe(child.id)
  expect(grandchildCopyId).not.toBe(grandchild.id)
  expect(engine.getBlock(grandchildCopyId)?.properties[parentProperty]).toEqual([childCopyId])
  engine.undo()
  expect(engine.getBlock(copy.id)).toBeUndefined()
  expect(engine.getBlock(grandchildCopyId)).toBeUndefined()
  engine.deleteDatabaseRows(collection.id, [child.id, parent.id])
  expect([parent, child, grandchild].every(row => !engine.getBlock(row.id)?.alive)).toBe(true)
  engine.undo()
  expect([parent, child, grandchild].every(row => engine.getBlock(row.id)?.alive)).toBe(true)
  engine.redo()
  engine.restoreBlock(parent.id)
  expect([parent, child, grandchild].every(row => engine.getBlock(row.id)?.alive)).toBe(true)
  expect(engine.getBlock(unrelatedTrash.id)?.alive).toBe(false)
}))

it('keeps sub-item display and collapsed branches independent across views', () => fixture(engine => {
  const space = engine.getSpaces()[0]
  const { collection, block, view: table } = engine.createDatabase({ parentTable: 'space', parentId: space.id, name: 'Schedule' })
  engine.setDatabaseSubItems(collection.id, true)
  const timeline = engine.createDatabaseView(collection.id, block.id, 'Timeline', 'timeline')
  const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
  const gallery = engine.createDatabaseView(collection.id, block.id, 'Gallery', 'gallery')
  const calendar = engine.createDatabaseView(collection.id, block.id, 'Calendar', 'calendar')
  const chart = engine.createDatabaseView(collection.id, block.id, 'Chart', 'chart')
  const getView = (id: string) => engine.getDatabaseBundle(collection.id)!.views.find(view => view.id === id)!
  expect([table, timeline, board, gallery, calendar, chart].map(getSubItemDisplay))
    .toEqual(['nested', 'nested', 'card', 'card', 'card', undefined])
  expect(getSubItemDisplay({ type: 'timeline', format: { ...board.format, sub_items_display: 'card' } })).toBe('nested')
  expect(() => engine.updateDatabaseSubItemView(timeline.id, { kind: 'display', display: 'card' })).toThrow(/Invalid/)
  expect(() => engine.updateDatabaseSubItemView(board.id, { kind: 'display', display: 'nested' })).toThrow(/Invalid/)
  expect(() => engine.updateDatabaseSubItemView(calendar.id, { kind: 'filter', filter: 'children' })).toThrow(/Invalid/)
  expect(getSubItemDisplay(engine.updateDatabaseSubItemView(board.id, { kind: 'display', display: 'flat' }))).toBe('flat')
  expect(getSubItemDisplay(getView(gallery.id))).toBe('card')

  const parent = engine.createDatabaseRow(collection.id, {}, 'Launch')
  engine.updateDatabaseSubItemView(table.id, { kind: 'collapse', rowId: parent.id, collapsed: true })
  engine.updateDatabaseSubItemView(timeline.id, { kind: 'collapse', rowId: parent.id, collapsed: true })
  const child = engine.createDatabaseRowForView(timeline.id, { parentRowId: parent.id })
  expect(getView(timeline.id).format.sub_items_collapsed).toEqual([])
  expect(getView(table.id).format.sub_items_collapsed).toEqual([parent.id])
  engine.undo()
  expect(engine.getBlock(child.id)).toBeUndefined()
  expect(getView(timeline.id).format.sub_items_collapsed).toEqual([parent.id])
}))
