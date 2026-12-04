import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getViewPropertyLayout, TopiaEngine, type ViewType } from '../index.js'

describe('View property layout', () => {
  let directory: string
  let engine: TopiaEngine
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'topia-property-layout-'))
    engine = new TopiaEngine({ workspaceDir: directory })
  })
  afterEach(() => {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  })

  function setup() {
    const { collection, block, view: table } = engine.createDatabase({
      parentId: engine.getSpaces()[0].id, parentTable: 'space',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: { id: 'status', name: 'Status', type: 'status' },
        owner: { id: 'owner', name: 'Owner', type: 'text' },
        tag: { id: 'tag', name: 'Tag', type: 'text' },
        effort: { id: 'effort', name: 'Effort', type: 'number' },
        due: { id: 'due', name: 'Due', type: 'date' }
      }
    })
    const add = (type: ViewType) => engine.createDatabaseView(collection.id, block.id, type, type)
    const read = (id: string) => engine.getDatabaseBundle(collection.id)!.views.find(view => view.id === id)!
    const schema = () => engine.getDatabaseBundle(collection.id)!.collection.schema
    const visible = (id: string) => getViewPropertyLayout(schema(), read(id)).filter(column => column.visible).map(column => column.property)
    return { collection, table, add, read, visible }
  }

  it('keeps the prior defaults until customization and allows revealing any card field', () => {
    const { collection, table, add, read, visible } = setup()
    const board = add('board')
    const gallery = add('gallery')
    const list = add('list')
    expect(visible(board.id)).toEqual(['title', 'owner', 'tag', 'effort'])
    expect(visible(gallery.id)).toEqual(['title', 'status', 'owner', 'tag'])
    expect(visible(list.id)).toEqual(['title', 'status', 'owner', 'tag', 'effort'])
    expect(visible(table.id)).toEqual(['title', 'status', 'owner', 'tag', 'effort', 'due'])
    engine.updateDatabaseViewPropertyLayout(board.id, { kind: 'visibility', propertyId: 'due', visible: true })
    engine.updateDatabaseViewPropertyLayout(board.id, { kind: 'move', propertyId: 'due', targetId: 'owner', side: 'before' })
    expect(visible(board.id)).toEqual(['title', 'due', 'owner', 'tag', 'effort'])
    expect(visible(gallery.id)).toEqual(['title', 'status', 'owner', 'tag'])
    expect(() => engine.updateDatabaseViewPropertyLayout(table.id, {
      kind: 'visibility', propertyId: 'title', visible: false
    })).toThrow(/visibility/)
    engine.updateDatabaseViewPropertyLayout(gallery.id, { kind: 'visibility', propertyId: 'title', visible: false })
    expect(visible(gallery.id)).toEqual(['status', 'owner', 'tag'])
    expect(visible(table.id)[0]).toBe('title')
    engine.undo()
    expect(read(gallery.id).format).toEqual(gallery.format)
    engine.undo()
    expect(visible(board.id)).toEqual(['title', 'owner', 'tag', 'effort', 'due'])
    engine.undo()
    expect(read(board.id).format).toEqual(board.format)
    engine.redo()
    engine.addDatabaseProperty(collection.id, { id: 'new', name: 'New field', type: 'text' })
    expect(visible(board.id)).not.toContain('new')
    expect(visible(table.id)).toContain('new')
  })

  it('merges field edits with the latest view metadata and retains hidden widths and wrapping', () => {
    const { table, read, visible } = setup()
    const peer = new TopiaEngine({ workspaceDir: directory })
    try {
      peer.setDatabaseViewPeekMode(table.id, 'full')
      peer.updateDatabaseViewPropertyLayout(table.id, { kind: 'width', propertyId: 'owner', width: 411 })
      engine.updateDatabaseViewPropertyLayout(table.id, { kind: 'wrap', propertyId: 'owner', wrap: true })
      engine.updateDatabaseViewPropertyLayout(table.id, { kind: 'visibility', propertyId: 'owner', visible: false })
      expect(read(table.id).format.peek_mode).toBe('full')
      expect(read(table.id).format.properties?.find(column => column.property === 'owner')).toEqual({
        property: 'owner', width: 411, wrap: true, visible: false
      })
      expect(visible(table.id)).not.toContain('owner')
      engine.updateDatabaseViewPropertyLayout(table.id, { kind: 'visibility', propertyId: 'owner', visible: true })
      expect(visible(table.id)).toContain('owner')
      expect(read(table.id).format.properties?.find(column => column.property === 'owner')?.width).toBe(411)
    } finally {
      peer.close()
    }
  })
})
