import { getColumnAggregationOptions } from './column-aggregation.js'
import { supportsFilterOperator } from './filter-operators.js'
import { canGroupBoardBy, canGroupTableBy } from '../types/collection.js'
import type { CollectionRecord, CollectionViewRecord, FilterGroup, PropertyType } from '../types/collection.js'

function requiredType(operator?: string): PropertyType | undefined {
  switch (operator) {
    case 'sum': case 'average': case 'min': case 'max':
    case 'gt': case 'gte': case 'lt': case 'lte':
      return 'number'
    case 'percent_checked': case 'checked': case 'unchecked':
      return 'checkbox'
    case 'date_before': case 'date_after':
      return 'date'
    default:
      return undefined
  }
}

function incompatibleFilter(group: FilterGroup, propertyId: string, target: PropertyType): boolean {
  return group.filters.some(filter => {
    if ('filters' in filter) return incompatibleFilter(filter, propertyId, target)
    return filter.property === propertyId && supportsFilterOperator(filter.operator, target) === false
  })
}

/** References keep their property ID. Reject conversions that would invalidate a typed consumer. */
export function assertConversionDependencies(
  collectionId: string, propertyId: string, target: PropertyType,
  views: CollectionViewRecord[], collections: CollectionRecord[]
): void {
  for (const view of views) {
    const { filter, group_by, sub_group_by, aggregations } = view.query
    if (filter && incompatibleFilter(filter, propertyId, target)) {
      throw new Error(`Update the filter in view "${view.name}" before changing this property type`)
    }
    const aggregation = aggregations?.[propertyId]
    if ((aggregation && !getColumnAggregationOptions(target).some(option => option.id === aggregation)) ||
        (view.format.date_property === propertyId && target !== 'date') ||
        (view.type === 'table' && group_by?.property === propertyId && !canGroupTableBy(target)) ||
        (view.type === 'board' && [group_by, sub_group_by].some(group => group?.property === propertyId) &&
          !canGroupBoardBy({ type: target }))) {
      throw new Error(`Update the configuration of view "${view.name}" before changing this property type`)
    }
  }
  for (const collection of collections) {
    for (const prop of Object.values(collection.schema)) {
      const rollup = prop.rollup
      if (prop.type !== 'rollup' || rollup?.target_property_id !== propertyId) continue
      const relation = collection.schema[rollup.relation_property_id]?.relation
      const required = requiredType(rollup.aggregation)
      if (relation?.collection_id === collectionId && required && required !== target) {
        throw new Error(`Update rollup "${collection.name} / ${prop.name}" before changing this property type`)
      }
    }
  }
}
