import { isDeepStrictEqual } from 'node:util'
import type { FilterCondition, FilterGroup, PropertySchema } from '../types/collection.js'
import { civilDay, filterNumber, relativePeriods, supportsFilterOperator } from './filter-operators.js'

type Node = FilterCondition | FilterGroup

/** Old unknown nodes may survive edits to their siblings. Each old occurrence is usable once. */
export function validateViewFilter(
  filter: FilterGroup, previous: FilterGroup | null, schema: Record<string, PropertySchema>,
  ownsRelatedRow: (collectionId: string, id: string) => boolean
): void {
  const historical: Node[] = []
  function collect(node: Node): void {
    if (node && typeof node === 'object' && 'filters' in node && Array.isArray(node.filters) && ['and', 'or'].includes(node.operator)) {
      node.filters.forEach(collect)
    } else historical.push(node)
  }
  if (previous) collect(previous)

  function validate(node: Node, root = false): void {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw new Error('Invalid filter node')
    if ('filters' in node && Array.isArray(node.filters) && ['and', 'or'].includes(node.operator)) {
      node.filters.forEach(child => validate(child))
      return
    }
    // Preserve even a retired operator/property without making it available to new rules.
    const index = historical.findIndex(old => isDeepStrictEqual(node, old))
    if (index >= 0 && (!root || 'filters' in node)) {
      historical.splice(index, 1)
      return
    }
    if (root || 'filters' in node) throw new Error('Expected an AND/OR filter group')
    if (typeof node.property !== 'string' || !Object.hasOwn(schema, node.property)) throw new Error('Unknown filter property')
    const prop = schema[node.property]
    if (!supportsFilterOperator(node.operator, prop.type)) throw new Error(`Unsupported filter operator ${node.operator} for ${prop.name}`)
    const operand = node.value
    switch (node.operator) {
      case 'is_empty': case 'is_not_empty': case 'checked': case 'unchecked':
        return
      case 'gt': case 'lt': case 'gte': case 'lte':
        if (filterNumber(operand) !== undefined) return
        break
      case 'date_relative':
        if (relativePeriods.some(period => operand === period)) return
        break
      case 'date_on': case 'date_before': case 'date_after': case 'date_on_or_before': case 'date_on_or_after':
        if (typeof operand === 'string' && operand.length === 10 && civilDay(operand) !== undefined) return
        break
      case 'is': case 'is_not':
      case 'has': case 'has_not':
        if (prop.type === 'relation') {
          if (typeof operand === 'string' && prop.relation && ownsRelatedRow(prop.relation.collection_id, operand)) return
        } else if (['multi_select', 'select', 'status'].includes(prop.type)) {
          if (prop.options?.some(option => option.value === operand)) return
        } else if (typeof operand === 'string' || typeof operand === 'boolean' ||
            (typeof operand === 'number' && Number.isFinite(operand))) return
        break
      default:
        if (typeof operand === 'string') return
    }
    throw new Error(`Invalid filter value for ${prop.name}`)
  }
  validate(filter, true)
}
