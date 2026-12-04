import { randomUUID } from 'node:crypto'
import type { DatabaseOptionEdit, FilterGroup, PropertySchema, SelectOption } from '../types/collection.js'

export function newDatabaseOption(value: string, index: number): SelectOption {
  const palette = ['gray', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink', 'brown']
  return { id: randomUUID(), value, color: palette[index % palette.length] }
}

export function appendDatabaseOption(property: PropertySchema, value: string): PropertySchema {
  const options = property.options ?? []
  const option = newDatabaseOption(value, options.length)
  const next = { ...property, options: [...options, option] }
  if (property.type === 'status' && property.groups?.length) {
    const destination = property.groups.find(group => group.name.toLowerCase() === 'to-do') ?? property.groups[0]
    next.groups = property.groups.map(group => group === destination
      ? { ...group, optionIds: [...group.optionIds, option.id] } : group)
  }
  return next
}

export function planPastedChoices(property: PropertySchema, value: unknown) {
  const labels = property.type === 'select' && typeof value === 'string' ? [value] :
    property.type === 'multi_select' && Array.isArray(value) && value.every(item => typeof item === 'string') ?
      value as string[] : undefined
  if (!labels) return { property, value }

  const original = property.options ?? []
  const options = [...original]
  const resolved: string[] = []
  for (const label of labels) {
    const normalized = label.trim()
    if (!normalized) continue
    const matching = options.find(option => option.value === label) ??
      options.find(option => option.value.trim().toLowerCase() === normalized.toLowerCase())
    if (matching) resolved.push(matching.value)
    else {
      options.push(newDatabaseOption(normalized, options.length))
      resolved.push(normalized)
    }
  }
  return {
    property: options.length === original.length ? property : { ...property, options },
    value: property.type === 'select' ? resolved[0] ?? null : resolved
  }
}

export function editOptionSchema(property: PropertySchema, optionId: string, edit: DatabaseOptionEdit): PropertySchema {
  const options = [...(property.options ?? [])]
  const from = options.findIndex(option => option.id === optionId)
  if (from < 0 || new Set(options.map(option => option.id)).size !== options.length) {
    throw new Error('Unknown or ambiguous option ID')
  }
  const previous = options[from]
  if (!edit || typeof edit !== 'object') throw new Error('Invalid option edit')
  switch (edit.action) {
    case 'update': {
      const value = edit.value === undefined ? previous.value : edit.value?.trim()
      const color = edit.color === undefined ? previous.color : edit.color?.trim()
      if (!value || !color) throw new Error('Option label and color must be nonempty')
      if (value === previous.value && color === previous.color) return property
      if (value !== previous.value && options.some(option =>
        option.id !== optionId && option.value.trim().toLowerCase() === value.toLowerCase()
      )) throw new Error('Duplicate option label')
      options[from] = { ...previous, value, color }
      break
    }
    case 'delete':
      options.splice(from, 1)
      break
    case 'move': {
      if (edit.side !== 'before' && edit.side !== 'after') throw new Error('Invalid move side')
      const target = options.findIndex(option => option.id === edit.targetId)
      if (target < 0 || target === from) throw new Error('Invalid option move target')
      const destination = target + Number(edit.side === 'after') - Number(from < target)
      if (destination === from) return property
      options.splice(from, 1)
      options.splice(destination, 0, previous)
      break
    }
    default:
      throw new Error('Unknown option edit action')
  }

  const next = { ...property, options }
  if (property.groups && edit.action !== 'update') {
    // A move changes order inside each status category, never membership.
    const ranks = new Map(options.map((option, index) => [option.id, index]))
    next.groups = property.groups.map(group => {
      const optionIds = [...new Set(group.optionIds)].filter(id => ranks.has(id))
      if (edit.action === 'move') optionIds.sort((a, b) => ranks.get(a)! - ranks.get(b)!)
      return { ...group, optionIds }
    })
  }
  return next
}

/** Rows and filter operands historically store option labels, not option IDs. */
export function replaceOptionValue(raw: unknown, oldLabel: string, newLabel: string | null): unknown {
  if (raw === oldLabel) return newLabel
  if (!Array.isArray(raw) || !raw.includes(oldLabel)) return raw
  const replaced = newLabel === null ? raw.filter(v => v !== oldLabel) : raw.map(v => v === oldLabel ? newLabel : v)
  return [...new Set(replaced)]
}

export function editOptionFilter(group: FilterGroup, propertyId: string, oldLabel: string, newLabel: string | null): FilterGroup {
  const filters: FilterGroup['filters'] = []
  let changed = false
  for (const filter of group.filters) {
    if ('filters' in filter) {
      const updated = editOptionFilter(filter, propertyId, oldLabel, newLabel)
      if (updated !== filter) changed = true
      if (updated === filter || updated.filters.length) filters.push(updated)
    } else if (filter.property === propertyId) {
      const value = replaceOptionValue(filter.value, oldLabel, newLabel)
      if (value === filter.value) filters.push(filter)
      else {
        changed = true
        if (value !== null && !(Array.isArray(value) && !value.length)) filters.push({ ...filter, value })
      }
    } else filters.push(filter)
  }
  return changed ? { ...group, filters } : group
}
