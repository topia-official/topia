import { canWriteWithDatabaseButton, type CollectionRecord, type DatabaseButtonAction, type DatabaseButtonAssignment, type DatabaseButtonConfig } from '../types/collection.js'
import { normalizeBatchCell } from './batch-cell.js'

export function normalizeDatabaseButton(
  config: DatabaseButtonConfig,
  source: CollectionRecord,
  getCollection: (id: string) => CollectionRecord
): DatabaseButtonConfig {
  const label = typeof config?.label === 'string' ? config.label.trim() : ''
  if (!label || label.length > 120) throw new Error('Enter a button label of up to 120 characters')
  if (config.confirmation !== undefined && (typeof config.confirmation !== 'string' || config.confirmation.length > 500)) {
    throw new Error('Confirmation must be at most 500 characters')
  }
  if (!Array.isArray(config.actions) || !config.actions.length || config.actions.length > 20) {
    throw new Error('Configure between 1 and 20 actions')
  }
  const actions = config.actions.map((action): DatabaseButtonAction => {
    if (action?.type !== 'create' && action?.type !== 'edit') throw new Error('Choose an action')
    if (action.type === 'create' && (typeof action.collectionId !== 'string' || !action.collectionId)) {
      throw new Error('Choose a destination database')
    }
    const collection = action.type === 'edit' ? source : getCollection(action.collectionId)
    if (!Array.isArray(action.values) || action.values.length > 50 || (action.type === 'edit' && !action.values.length)) {
      throw new Error('Choose the properties to update')
    }
    const seen = new Set<string>()
    const values = action.values.map((assignment): DatabaseButtonAssignment => {
      const id = assignment?.propertyId
      const property = typeof id === 'string' && Object.hasOwn(collection.schema, id) ? collection.schema[id] : undefined
      if (!property || !canWriteWithDatabaseButton(property)) throw new Error('Choose a writable property')
      if (seen.has(id)) throw new Error(`Choose ${property.name} only once in each action`)
      seen.add(id)
      if (assignment.mode === 'today' && property.type === 'date') {
        return { propertyId: id, mode: 'today' }
      }
      if (assignment.mode !== 'value') throw new Error(`Invalid action value for ${property.name}`)
      return { propertyId: id, mode: 'value', value: normalizeBatchCell(property, assignment.value) }
    })
    return action.type === 'edit'
      ? { type: 'edit', values }
      : { type: 'create', collectionId: collection.id, values, ...(action.open === true ? { open: true } : {}) }
  })
  const confirmation = config.confirmation?.trim()
  return { label, actions, ...(confirmation ? { confirmation } : {}) }
}
