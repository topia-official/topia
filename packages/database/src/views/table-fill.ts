import { getRowPropertyRawValue, type BlockRecord, type CollectionRecord, type DatabaseCellChange, type PropertySchema } from '@topia/core/shared'
import { gridFillValue } from './table-clipboard.js'

export type GridArea = { top: number; bottom: number; left: number; right: number }
export type FillAxis = 'rows' | 'columns'
export type GridFill = { source: GridArea; area: GridArea; axis: FillAxis }

export function inGridArea(area: GridArea, row: number, column: number): boolean {
  return row >= area.top && row <= area.bottom && column >= area.left && column <= area.right
}

export function gridFillChanges(
  { source, area, axis }: GridFill,
  rows: BlockRecord[], properties: PropertySchema[], schema: CollectionRecord['schema'],
  relatedRowsById?: Record<string, BlockRecord>,
  relatedCollectionsById?: Record<string, CollectionRecord>
): DatabaseCellChange[] {
  const vertical = axis === 'rows'
  const sourceStart = vertical ? source.top : source.left
  const sourceEnd = vertical ? source.bottom : source.right
  const first = vertical ? area.top : area.left
  const last = vertical ? area.bottom : area.right
  const period = sourceEnd - sourceStart + 1
  const changes: DatabaseCellChange[] = []
  for (let index = first; index <= last; index++) {
    if (index >= sourceStart && index <= sourceEnd) continue
    const origin = sourceStart + ((index - sourceStart) % period + period) % period
    const start = vertical ? area.left : area.top
    const end = vertical ? area.right : area.bottom
    for (let cross = start; cross <= end; cross++) {
      const sourceRow = rows[vertical ? origin : cross]
      const sourceProperty = properties[vertical ? cross : origin]
      const targetRow = rows[vertical ? index : cross]
      const targetProperty = properties[vertical ? cross : index]
      const richTitle = sourceProperty.type === 'title' && targetProperty.type === 'title'
      const value = richTitle ? sourceRow.properties.title ?? [] : gridFillValue(sourceProperty, targetProperty,
        getRowPropertyRawValue(sourceRow, sourceProperty.id, schema, relatedRowsById, undefined, relatedCollectionsById))
      const current = richTitle ? targetRow.properties.title ?? [] :
        getRowPropertyRawValue(targetRow, targetProperty.id, schema, relatedRowsById, undefined, relatedCollectionsById)
      if (value !== undefined && JSON.stringify(value) !== JSON.stringify(current ?? null)) {
        changes.push({ rowId: targetRow.id, propertyId: targetProperty.id, value })
      }
    }
  }
  return changes
}
