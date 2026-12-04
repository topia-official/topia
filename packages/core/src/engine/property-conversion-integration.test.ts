import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine } from './workspace-service.js'

describe('database property conversion through the engine', () => {
  let engine: TopiaEngine
  let directory: string
  let collectionId: string
  let viewId: string
  const schema = () => engine.getDatabaseBundle(collectionId)!.collection.schema
  const latest = () => engine.tx.getRecentTransactions(1)[0].id
  const createRow = (value: unknown) => engine.createDatabaseRow(collectionId, { metric: value })

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'topia-convert-property-'))
    engine = new TopiaEngine({ workspaceDir: directory })
    const database = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        metric: { id: 'metric', name: 'Metric', type: 'text' }
      }
    })
    collectionId = database.collection.id
    viewId = database.view.id
  })
  afterEach(() => {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  })

  it('rechecks loss after preview, migrates stored values including trash, and undoes and redoes the entire edit', () => {
    const live = createRow('42')
    const missing = engine.createDatabaseRow(collectionId)
    const beforePreview = latest()
    expect(engine.previewDatabasePropertyConversion(collectionId, 'metric', 'number')).toEqual({ rowsAffected: 1, valuesCleared: 0 })
    expect(latest()).toBe(beforePreview)
    const trashed = createRow('bad')
    engine.trashBlock(trashed.id)
    const before = latest()
    let notifications = 0
    engine.subscribe(() => notifications++)
    const result = { rowsAffected: 2, valuesCleared: 1, lossToken: expect.stringMatching(/^[a-f0-9]{64}$/) }
    expect(engine.previewDatabasePropertyConversion(collectionId, 'metric', 'number')).toEqual(result)
    expect(() => engine.convertDatabaseProperty(collectionId, 'metric', 'number')).toThrow(/clear|loss/i)
    expect(latest()).toBe(before)
    expect(notifications).toBe(0)
    expect(engine.convertDatabaseProperty(collectionId, 'metric', 'number', true)).toEqual(result)
    expect(notifications).toBe(1)
    expect(schema().metric).toMatchObject({ id: 'metric', name: 'Metric', type: 'number' })
    expect(engine.getBlock(live.id)?.properties.metric).toBe(42)
    expect(engine.getBlock(missing.id)?.properties).not.toHaveProperty('metric')
    expect(engine.getBlock(trashed.id)).toMatchObject({ alive: false, properties: { metric: null } })
    engine.undo()
    expect(schema().metric.type).toBe('text')
    expect(engine.getBlock(live.id)?.properties.metric).toBe('42')
    expect(engine.getBlock(trashed.id)).toMatchObject({ alive: false, properties: { metric: 'bad' } })
    engine.redo()
    expect(schema().metric.type).toBe('number')
    expect(engine.getBlock(trashed.id)?.properties.metric).toBeNull()
    expect(engine.getBlock(live.id)?.properties.metric).toBe(42)
  })

  it('binds confirmation to the live loss set, not the count or the version of the database', () => {
    const bad = createRow('cannot parse')
    const good = createRow('42')
    const preview = () => engine.previewDatabasePropertyConversion(collectionId, 'metric', 'number')
    const initial = preview()
    expect(initial.lossToken).toBeTruthy()
    expect(preview()).toEqual(initial)
    // An independent connection writes between preview and confirmation.
    const peer = new TopiaEngine({ workspaceDir: directory })
    try {
      peer.updateDatabaseRowProperty(bad.id, 'metric', 'different invalid value')
      const updated = preview()
      expect(updated.valuesCleared).toBe(initial.valuesCleared)
      expect(updated.lossToken).not.toBe(initial.lossToken)
      const before = latest()
      expect(() => engine.convertDatabaseProperty(collectionId, 'metric', 'number', true, initial.lossToken)).toThrow(/refresh/i)
      expect(latest()).toBe(before)
      expect(engine.getBlock(bad.id)?.properties.metric).toBe('different invalid value')

      peer.updateDatabaseRowProperty(bad.id, 'title', 'unrelated edit on at-risk row')
      peer.updateDatabaseRowProperty(good.id, 'metric', '99')
      expect(preview().lossToken).toBe(updated.lossToken)
      expect(engine.convertDatabaseProperty(collectionId, 'metric', 'number', true, updated.lossToken)).toEqual(updated)
      expect(engine.getBlock(good.id)?.properties.metric).toBe(99)
      const committed = latest()
      expect(engine.convertDatabaseProperty(collectionId, 'metric', 'number', true, initial.lossToken))
        .toEqual({ rowsAffected: 0, valuesCleared: 0 })
      expect(latest()).toBe(committed)
    } finally {
      peer.close()
    }
  })

  it('binds tokens to row identity, target type and source schema with stable JSON object key ordering', () => {
    const first = createRow({ x: 1, y: 2 })
    const second = createRow(null)
    const preview = () => engine.previewDatabasePropertyConversion(collectionId, 'metric', 'number').lossToken
    const initial = preview()
    expect(initial).toBeTruthy()
    engine.updateDatabaseRowProperty(first.id, 'metric', { y: 2, x: 1 })
    expect(preview()).toBe(initial)
    expect(engine.previewDatabasePropertyConversion(collectionId, 'metric', 'date').lossToken).not.toBe(initial)
    engine.updateDatabaseRowProperty(first.id, 'metric', null)
    engine.updateDatabaseRowProperty(second.id, 'metric', { x: 1, y: 2 })
    const moved = preview()
    expect(moved).not.toBe(initial)
    engine.addDatabaseProperty(collectionId, { ...schema().metric, name: 'New name' })
    expect(preview()).not.toBe(moved)
    expect(() => engine.convertDatabaseProperty(collectionId, 'metric', 'number', true, moved)).toThrow(/refresh/i)
  })

  it('preserves option identities across compatible conversions and leaves same-type history untouched', () => {
    const options = [{ id: 'blue', value: 'Blue', color: 'blue' }]
    engine.addDatabaseProperty(collectionId, { id: 'tag', name: 'Tag', type: 'select', options })
    const row = engine.createDatabaseRow(collectionId, { tag: 'Blue' })
    engine.convertDatabaseProperty(collectionId, 'tag', 'multi_select')
    expect(schema().tag.options).toEqual(options)
    expect(engine.getBlock(row.id)?.properties.tag).toEqual(['Blue'])
    const before = latest()
    expect(engine.convertDatabaseProperty(collectionId, 'tag', 'multi_select')).toEqual({ rowsAffected: 0, valuesCleared: 0 })
    expect(latest()).toBe(before)
    engine.undo()
    expect(schema().tag).toEqual({ id: 'tag', name: 'Tag', type: 'select', options })
    expect(engine.getBlock(row.id)?.properties.tag).toBe('Blue')
  })

  it('guards unsupported sources, targets, and nested filters without silently removing references', () => {
    engine.addDatabaseProperty(collectionId, { id: 'calc', name: 'Calc', type: 'formula' })
    for (const [property, target] of [
      ['title', 'text'], ['calc', 'number'], ['calc', 'formula'], ['metric', 'title'], ['metric', 'relation']
    ] as const) {
      expect(() => engine.previewDatabasePropertyConversion(collectionId, property, target)).toThrow()
      expect(() => engine.convertDatabaseProperty(collectionId, property, target, true)).toThrow()
    }
    engine.convertDatabaseProperty(collectionId, 'metric', 'number')
    const view = engine.updateDatabaseView(viewId, { query: { filter: {
      operator: 'and', filters: [{ operator: 'or', filters: [{ property: 'metric', operator: 'gt', value: 0 }] }]
    } } })
    const before = latest()
    expect(() => engine.convertDatabaseProperty(collectionId, 'metric', 'text', true)).toThrow(/filter/i)
    expect(latest()).toBe(before)
    expect(engine.getDatabaseBundle(collectionId)!.views[0].query).toEqual(view.query)
    engine.updateDatabaseView(viewId, { query: { filter: {
      operator: 'and', filters: [{ property: 'metric', operator: 'is_not_empty' }]
    } } })
    engine.convertDatabaseProperty(collectionId, 'metric', 'text')
    expect(engine.getDatabaseBundle(collectionId)!.views[0].query.filter?.filters).toEqual([
      { property: 'metric', operator: 'is_not_empty' }
    ])
  })

  it('checks rollups against the relation target collection and preserves compatible rollups', () => {
    engine.convertDatabaseProperty(collectionId, 'metric', 'number')
    const other = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' }).collection
    const linked = engine.createRelationProperty(other.id, collectionId, 'Members', false)
    const relation = Object.values(linked.schema).find(prop => prop.type === 'relation')!
    const rollup = {
      id: 'total', name: 'Total', type: 'rollup' as const,
      rollup: { relation_property_id: relation.id, target_property_id: 'metric', aggregation: 'sum' }
    }
    engine.addDatabaseProperty(other.id, rollup)
    expect(() => engine.previewDatabasePropertyConversion(collectionId, 'metric', 'text')).toThrow(/rollup/i)
    engine.addDatabaseProperty(other.id, { ...rollup, rollup: { ...rollup.rollup, aggregation: 'count_values' } })
    engine.convertDatabaseProperty(collectionId, 'metric', 'text')
    expect(engine.getDatabaseBundle(other.id)!.collection.schema.total.rollup?.target_property_id).toBe('metric')
  })

  it('rolls back the schema and the first migrated value if SQLite rejects a later row', () => {
    const first = createRow('10')
    const second = createRow('20')
    engine.db.exec(`CREATE TEMP TRIGGER reject_conversion BEFORE UPDATE ON blocks
      WHEN json_extract(OLD.properties, '$.metric') = '20'
      BEGIN SELECT RAISE(ABORT, 'conversion failed'); END`)
    const before = latest()
    expect(() => engine.convertDatabaseProperty(collectionId, 'metric', 'number')).toThrow(/conversion failed/)
    expect(schema().metric.type).toBe('text')
    expect(engine.getBlock(first.id)).toEqual(first)
    expect(engine.getBlock(second.id)).toEqual(second)
    expect(latest()).toBe(before)
  })
})
