import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine, getRowPropertyRawValue } from '../index.js'

describe('Relation links and rollup settings', () => {
  let directory: string
  let engine: TopiaEngine
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'topia-relations-'))
    engine = new TopiaEngine({ workspaceDir: directory })
  })
  afterEach(() => {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  })

  function setup() {
    const parentId = engine.getSpaces()[0].id
    const source = engine.createDatabase({ parentId, parentTable: 'space', name: 'Orders' }).collection
    const target = engine.createDatabase({ parentId, parentTable: 'space', name: 'Items' }).collection
    engine.addDatabaseProperty(target.id, { id: 'amount', type: 'number', name: 'Price' })
    engine.addDatabaseProperty(target.id, { id: 'date', type: 'date', name: 'Delivery date' })
    engine.addDatabaseProperty(target.id, { id: 'accepted', type: 'checkbox', name: 'Accepted' })
    const related = engine.createRelationProperty(source.id, target.id, 'Order items', true)
    const field = Object.values(related.schema).find(property => property.type === 'relation')!
    const row = engine.createDatabaseRow(source.id, {}, 'Order 1')
    const a = engine.createDatabaseRow(target.id, { amount: 10, date: { start: '2027-01-03' }, accepted: false }, 'Small item')
    const b = engine.createDatabaseRow(target.id, { amount: 20, date: { start: '2027-01-05', end: '2027-01-07' }, accepted: true }, 'Large item')
    return { source, target, row, field, a, b }
  }

  it('sets one edge without replacing other edits and removes the backlink on trashed rows', () => {
    const { source, target, row, field, a, b } = setup()
    const back = field.relation!.synced_property_id!
    const state = () => engine.getBlock(row.id)!.properties[field.id]
    const backlink = (id: string) => engine.getBlock(id)!.properties[back]
    const peer = new TopiaEngine({ workspaceDir: directory })
    try {
      engine.setDatabaseRelationLink(row.id, field.id, a.id, true)
      peer.setDatabaseRelationLink(row.id, field.id, b.id, true)
      expect(state()).toEqual([a.id, b.id])
      expect(backlink(a.id)).toEqual([row.id])
      expect(backlink(b.id)).toEqual([row.id])
      expect(engine.setDatabaseRelationLink(row.id, field.id, b.id, true).properties[field.id]).toEqual([a.id, b.id])
      const unrelated = engine.createDatabaseRow(source.id, {}, 'Wrong collection')
      const template = engine.createDatabaseTemplate(target.id)
      expect(() => engine.setDatabaseRelationLink(row.id, field.id, unrelated.id, true)).toThrow(/unavailable/)
      expect(() => engine.setDatabaseRelationLink(row.id, field.id, template.id, true)).toThrow(/unavailable/)
      engine.trashBlock(a.id)
      const c = engine.createDatabaseRow(target.id)
      peer.setDatabaseRelationLink(row.id, field.id, c.id, true)
      expect(state()).toEqual([a.id, b.id, c.id])
      engine.setDatabaseRelationLink(row.id, field.id, a.id, false)
      expect(state()).toEqual([b.id, c.id])
      expect(backlink(a.id)).toEqual([])
      engine.undo()
      expect(state()).toEqual([a.id, b.id, c.id])
      expect(backlink(a.id)).toEqual([row.id])
      engine.redo()
      expect(backlink(a.id)).toEqual([])
      engine.restoreBlock(a.id)
      expect(backlink(a.id)).toEqual([])
    } finally {
      peer.close()
    }
  })

  it('validates live targets and changes a rollup without overwriting other schema edits', () => {
    const { source, row, field, a, b } = setup()
    for (const target of [a, b]) engine.setDatabaseRelationLink(row.id, field.id, target.id, true)
    const original = { relation_property_id: field.id, target_property_id: 'amount', aggregation: 'sum' }
    engine.createDatabaseRollup(source.id, { id: 'total', name: 'Total', type: 'rollup', rollup: original })
    const bundle = () => engine.getDatabaseBundle(source.id)!
    const config = () => bundle().collection.schema.total.rollup!
    function value() {
      const { collection, rows, relatedRowsById } = bundle()
      return getRowPropertyRawValue(rows[0], 'total', collection.schema, relatedRowsById)
    }
    expect(value()).toBe(30)
    expect(() => engine.updateDatabaseRollup(source.id, 'total', { ...original, target_property_id: 'missing' }, original)).toThrow(/target/)
    expect(() => engine.updateDatabaseRollup(source.id, 'total', { ...original, target_property_id: 'title' }, original)).toThrow(/calculation/)
    const median = { ...original, aggregation: 'median' }
    engine.updateDatabaseRollup(source.id, 'total', median, config())
    expect(value()).toBe(15)
    expect(() => engine.updateDatabaseRollup(source.id, 'total', original, original)).toThrow(/changed/)
    const peer = new TopiaEngine({ workspaceDir: directory })
    try {
      peer.addDatabaseProperty(source.id, { id: 'memo', name: 'Memo', type: 'text' })
      engine.updateDatabaseRollup(source.id, 'total', { ...original, target_property_id: 'date', aggregation: 'latest_date' }, median)
      expect(value()).toBe('2027-01-07')
      expect(bundle().collection.schema.memo.name).toBe('Memo')
      engine.updateDatabaseRollup(source.id, 'total', { ...original, target_property_id: 'accepted', aggregation: 'count_unchecked' }, config())
      expect(value()).toBe(1)
      engine.undo()
      expect(value()).toBe('2027-01-07')
      engine.undo()
      expect(value()).toBe(15)
      expect(bundle().collection.schema.memo.name).toBe('Memo')
    } finally {
      peer.close()
    }
  })
})
