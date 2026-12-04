import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getGalleryPreviewSource, TopiaEngine, plainTextToRichText, queryDatabaseRows } from '../index.js'

describe('Gallery layout and order', () => {
  let directory: string
  let engine: TopiaEngine

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'topia-gallery-'))
    engine = new TopiaEngine({ workspaceDir: directory })
  })
  afterEach(() => {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  })

  function setup() {
    const db = engine.createDatabase({ parentId: engine.getSpaces()[0].id, parentTable: 'space', inline: false })
    const gallery = engine.createDatabaseView(db.collection.id, db.block.id, 'Gallery', 'gallery')
    const read = () => engine.getDatabaseBundle(db.collection.id)!.views.find(view => view.id === gallery.id)!
    return { ...db, gallery, read }
  }

  it('reads only the first live body block of records in the requested gallery', () => {
    const { collection, gallery, view } = setup()
    const row = engine.createDatabaseRow(collection.id, {}, 'Illustrated')
    const long = engine.createDatabaseRow(collection.id, {}, 'Long text')
    const template = engine.createDatabaseTemplate(collection.id)
    const outside = setup()
    const other = engine.createDatabaseRow(outside.collection.id, {}, 'Other database')
    const image = 'topia-asset://photo'
    const first = engine.createBlock({ parentId: row.id, type: 'text', title: 'First block' })
    engine.createBlock({ parentId: row.id, afterId: first.id, type: 'image', properties: { source: plainTextToRichText(image) } })
    engine.createBlock({ parentId: long.id, type: 'text', title: '中'.repeat(420) })
    engine.createBlock({ parentId: template.id, type: 'text', title: 'Template text' })
    engine.createBlock({ parentId: other.id, type: 'text', title: 'Other text' })
    const ids = [row.id, row.id, long.id, template.id, other.id, 'missing']
    expect(engine.getGalleryContentPreviews(gallery.id, ids)).toEqual({})
    engine.updateGalleryLayout(gallery.id, { kind: 'preview', source: 'page_content' })
    expect(engine.getGalleryContentPreviews(view.id, ids)).toEqual({})
    expect(engine.getGalleryContentPreviews(gallery.id, ids)).toEqual({
      [row.id]: { kind: 'text', text: 'First block' },
      [long.id]: { kind: 'text', text: '中'.repeat(359) + '…' }
    })
    engine.trashBlock(first.id)
    expect(engine.getGalleryContentPreviews(gallery.id, [row.id])).toEqual({ [row.id]: { kind: 'image', source: image } })
    engine.trashBlock(row.id)
    expect(engine.getGalleryContentPreviews(gallery.id, [row.id])).toEqual({})
  })

  it('merges layout and property display edits, keeping both reversible', () => {
    const { gallery, read } = setup()
    engine.updateDatabaseViewPropertyLayout(gallery.id, { kind: 'visibility', propertyId: 'title', visible: false })
    engine.updateGalleryLayout(gallery.id, { kind: 'preview', source: 'none' })
    engine.updateGalleryLayout(gallery.id, { kind: 'size', size: 'small' })
    engine.updateGalleryLayout(gallery.id, { kind: 'fit', fit: true })
    expect(read().format).toMatchObject({
      cover_source: 'none', card_size: 'small', fit_image: true, card_properties_customized: true,
      properties: [{ property: 'title', visible: false }]
    })
    engine.undo()
    expect(read().format.fit_image).toBeUndefined()
    expect(read().format.card_size).toBe('small')
    engine.redo()
    expect(read().format.fit_image).toBe(true)
  })

  it('uses a file property as an undoable gallery preview and falls back when it is unavailable', () => {
    const { collection, gallery, read } = setup()
    const attachments = { id: 'uploads', name: 'Evidence', type: 'files' } as const
    const schema = { ...collection.schema, uploads: attachments }
    engine.addDatabaseProperty(collection.id, attachments)
    expect(() => engine.updateGalleryLayout(gallery.id, { kind: 'preview', source: 'files:title' })).toThrow(/Invalid gallery preview/)
    engine.updateGalleryLayout(gallery.id, { kind: 'preview', source: 'files:uploads' })
    expect(read().format.cover_source).toBe('files:uploads')
    expect(getGalleryPreviewSource('uploads', schema)).toBe('files:uploads')
    engine.undo()
    expect(getGalleryPreviewSource(read().format.cover_source, schema)).toBe('page_cover')
    engine.redo()
    expect(getGalleryPreviewSource(read().format.cover_source, schema)).toBe('files:uploads')
    expect(getGalleryPreviewSource(read().format.cover_source, collection.schema)).toBe('page_cover')
  })

  it('keeps manual order per view, respects sorts and remaps row IDs when duplicating', () => {
    const { block, collection, gallery, view, read } = setup()
    const c = engine.createDatabaseRow(collection.id, {}, 'Charlie')
    const a = engine.createDatabaseRow(collection.id, {}, 'Alpha')
    const b = engine.createDatabaseRow(collection.id, {}, 'Bravo')
    const order = () => read().format.gallery_order
    engine.moveGalleryCard(gallery.id, b.id, c.id, 'before')
    expect(order()).toEqual([b.id, c.id, a.id])
    expect(engine.getDatabaseBundle(collection.id, [view.id])!.views[0].format.table_order).toBeUndefined()
    engine.undo()
    expect(order()).toBeUndefined()
    engine.redo()
    const sorts = [{ property: 'title', direction: 'ascending' }] as const
    engine.updateDatabaseViewSorts(gallery.id, [...sorts], [])
    engine.moveGalleryCard(gallery.id, a.id, b.id, 'before')
    expect(order()).toEqual([b.id, c.id, a.id])
    const rows = engine.getDatabaseBundle(collection.id)!.rows
    expect(queryDatabaseRows(rows, collection, read().query, undefined, order()).map(row => row.id)).toEqual([a.id, b.id, c.id])
    const clone = engine.duplicateBlock(block.id)
    const copy = engine.getDatabaseBundle(clone.format.collection_id!)!
    const idsByTitle = new Map(copy.rows.map(row => [JSON.stringify(row.properties.title), row.id]))
    const copiedGallery = copy.views.find(view => view.type === 'gallery')!
    expect(copiedGallery.format.gallery_order).toEqual([b, c, a].map(row => idsByTitle.get(JSON.stringify(row.properties.title))))
    expect(copiedGallery.format.gallery_order).not.toContain(a.id)
  })
})
