import { PageIcon } from '@topia/core/page-icon'
import { useState } from 'react'
import { ChevronDown, ChevronRight, FileText, ListPlus, Plus } from 'lucide-react'
import type { PropertyRelationships, UpdateFormulaProperty } from '../types.js'
import {
  requestsNewTab, richTextToPlainText,
  type BlockProperties,
  type BlockRecord,
  type DatabaseRecordColors,
  type PropertySchema
} from '@topia/core/shared'
import { getOptionDotClass, PropertyCell } from '../components/PropertyCell.js'
import { SubItemToggle, type SubItemViewControls } from '../components/SubItemControls.js'
import type { TableGroup } from './table-groups.js'

interface ListViewProps {
  rows: BlockRecord[]
  conditionalColors?: ReadonlyMap<string, DatabaseRecordColors>
  groups?: TableGroup[]
  properties: PropertySchema[]
  schema: Record<string, PropertySchema>
  relatedRowsById?: Record<string, BlockRecord>
  relationships?: PropertyRelationships
  subItems?: SubItemViewControls
  onUpdateFormula?: UpdateFormulaProperty
  onUpdateCell: (rowId: string, propId: string, value: unknown) => void
  onCreateRow: (initial?: BlockProperties) => void
  onToggleGroup: (key: string, collapsed: boolean) => Promise<boolean>
  onOpenRow: (rowId: string, newTab?: boolean) => void
}

export function ListView({
  rows,
  conditionalColors,
  groups,
  properties,
  schema,
  relatedRowsById,
  relationships,
  subItems,
  onUpdateCell,
  onUpdateFormula,
  onCreateRow,
  onToggleGroup,
  onOpenRow
}: ListViewProps) {
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  async function addSubItem(parentId: string) {
    if (creating || !subItems) return
    setCreating(true)
    setError('')
    try { onOpenRow(await subItems.onAdd(parentId)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setCreating(false) }
  }
  const renderRows = (items: BlockRecord[]) => items.map(row => {
    const branch = subItems?.rows.get(row.id)
    return (
      <div
        key={row.id} data-page-find-region="" data-list-row={row.id} data-record-navigation-id={row.id}
        data-sub-item-depth={branch?.depth} data-conditional-color={conditionalColors?.get(row.id)?.record}
        onClick={event => onOpenRow(row.id, requestsNewTab(event))}
        className="group flex cursor-pointer items-center justify-between gap-4 px-3 py-2 transition-colors hover:bg-[var(--bg-hover)]"
      >
        <div className="flex min-w-0 items-center gap-1">
          {branch && subItems && <SubItemToggle row={branch} onToggle={collapsed => subItems.onToggle(row.id, collapsed)} />}
          <button type="button" onClick={event => { event.stopPropagation(); onOpenRow(row.id, requestsNewTab(event)) }}
            className="flex min-w-0 cursor-pointer items-center gap-2 rounded text-left text-[14px] font-medium text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)]">
            <span aria-hidden className="shrink-0">
              {<PageIcon value={row.format.page_icon} fallback={<FileText size={14} className="text-[var(--text-muted)]" />} />}
            </span>
            <span className="truncate">
              {richTextToPlainText(row.properties.title) || <span data-page-find-ignore="">Untitled</span>}
            </span>
          </button>
          {subItems && <button type="button" disabled={creating} aria-label="Add sub-item" title="Add sub-item"
            onClick={event => { event.stopPropagation(); void addSubItem(row.id) }}
            className="grid size-6 shrink-0 place-items-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-active)] group-hover:opacity-100 group-focus-within:opacity-100">
            <ListPlus size={14} aria-hidden />
          </button>}
        </div>

        {properties.length > 0 && <div
          onClick={(e) => e.stopPropagation()}
          className="flex max-w-[65%] flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs"
        >
          {properties.map((prop) => (
            <div key={prop.id} data-card-property={prop.id} className="max-w-[140px]">
              <PropertyCell
                row={row}
                property={prop}
                schema={schema}
                relatedRowsById={relatedRowsById}
                relationships={relationships}
                onUpdateFormula={onUpdateFormula && ((expression, expected) => onUpdateFormula(prop.id, expression, expected))}
                compact
                onChange={(val) => onUpdateCell(row.id, prop.id, val)}
                onOpenRelatedRow={onOpenRow}
              />
            </div>
          ))}
        </div>}
      </div>
    )
  })
  const newPage = (initial?: BlockProperties) => (
    <button
      type="button"
      onClick={() => onCreateRow(initial)}
      className="flex w-full items-center gap-1.5 px-3 py-2 text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
    >
      <Plus size={14} />
      <span>New page</span>
    </button>
  )
  return (
    <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
      {error && <div role="alert" className="px-3 py-2 text-xs text-[var(--accent-red)]">{error}</div>}
      {groups?.length ? groups.map(group => (
        <section key={group.key} data-list-group={group.key}>
          <button type="button" aria-expanded={!group.collapsed}
            onClick={() => void onToggleGroup(group.key, !group.collapsed)}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
            {group.collapsed ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            {group.color && <span className={'size-1.5 rounded-full ' + getOptionDotClass(group.color)} aria-hidden />}
            <span>{group.label}</span>
            <span className="text-xs text-[var(--text-muted)]">{group.rows.length}</span>
          </button>
          {!group.collapsed && <div className="divide-y divide-[var(--border-subtle)] pl-4">
            {renderRows(group.rows)}
            {newPage(group.initialProperties)}
          </div>}
        </section>
      )) : <>{renderRows(rows)}{newPage()}</>}
    </div>
  )
}
