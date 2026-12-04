import type { BlockProperties, BlockRecord } from '../types/block.js'
import { taskDependencyIds, type CollectionRecord, type PropertySchema } from '../types/collection.js'
import { normalizeBatchCell } from './batch-cell.js'
import { planPastedChoices } from './database-option.js'

export interface MoveRowCells {
  properties: BlockProperties
  links: Array<{ propertyId: string; ids: string[] }>
}

const generated = new Set(['title', 'formula', 'rollup', 'button', 'created_time', 'last_edited_time', 'unique_id'])
const key = (property: PropertySchema) => JSON.stringify([property.name.trim().toLowerCase(), property.type])
const managed = (property: PropertySchema) => property.relation?.sub_item_role || property.relation?.dependency_role

/** Match only unambiguous fields; the destination schema defines the meaning of each value. */
export function planDatabaseRowCells(
  source: CollectionRecord, destination: CollectionRecord, rows: BlockRecord[], read: (id: string) => BlockRecord | undefined
) {
  const destinationByLabel = new Map<string, PropertySchema[]>()
  const sourceLabels = new Map<string, number>()
  for (const property of Object.values(source.schema)) {
    if (!managed(property)) sourceLabels.set(key(property), (sourceLabels.get(key(property)) ?? 0) + 1)
  }
  for (const property of Object.values(destination.schema)) {
    if (managed(property)) continue
    const label = key(property)
    const values = destinationByLabel.get(label) ?? []
    values.push(property)
    destinationByLabel.set(label, values)
  }
  const moving = new Set(rows.map(row => row.id))
  const unmatched = new Set<string>()
  const choices = new Map<string, PropertySchema>()
  const plans = new Map<string, MoveRowCells>()

  for (const row of rows) {
    const properties: BlockProperties = Object.assign(Object.create(null), { title: row.properties.title ?? [] })
    const links: MoveRowCells['links'] = []
    plans.set(row.id, { properties, links })
    for (const [id, raw] of Object.entries(row.properties)) {
      const field = Object.hasOwn(source.schema, id) ? source.schema[id] : undefined
      if (!field || managed(field) || raw == null || raw === '' || (Array.isArray(raw) && !raw.length)) continue
      if (generated.has(field.type)) {
        if (field.type === 'unique_id') unmatched.add(field.name)
        continue
      }
      const label = key(field)
      const candidates = destinationByLabel.get(label) ?? []
      const match = candidates.find(candidate => candidate.id === id) ??
        (candidates.length === 1 && sourceLabels.get(label) === 1 ? candidates[0] : undefined)
      if (!match) { unmatched.add(field.name); continue }
      const property = choices.get(match.id) ?? match
      if (field.type === 'relation') {
        const oldCollection = field.relation?.collection_id
        const newCollection = property.relation?.collection_id
        const valid = taskDependencyIds(row, id).filter(target => {
          const linked = read(target)
          if (!oldCollection || !newCollection || !linked?.alive || linked.type !== 'page' ||
              linked.parent_table !== 'collection' || linked.parent_id !== oldCollection) return false
          return (moving.has(target) ? destination.id : linked.parent_id) === newCollection
        })
        if (valid.length) links.push({ propertyId: property.id, ids: valid })
        if (valid.length !== (Array.isArray(raw) ? raw.length : 1)) unmatched.add(field.name)
        continue
      }
      if (field.type === 'files' && Array.isArray(raw)) {
        properties[property.id] = raw
        continue
      }
      try {
        const value = property.type === 'status' && typeof raw === 'string'
          ? property.options?.find(option => option.value.trim().toLowerCase() === raw.trim().toLowerCase())?.value ?? raw : raw
        const planned = planPastedChoices(property, value)
        properties[property.id] = normalizeBatchCell(planned.property, planned.value)
        if (planned.property !== property) choices.set(property.id, planned.property)
      } catch (error) {
        if (!(error instanceof Error)) throw error
        unmatched.add(field.name)
      }
    }
  }
  return { plans, choices, unmatched }
}
