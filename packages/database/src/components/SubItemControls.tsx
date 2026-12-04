import { useState } from 'react'
import { ChevronDown, ChevronRight, CornerDownRight } from 'lucide-react'
import { getSubItemDisplay, requestsNewTab, richTextToPlainText, subItemViewKind, type BlockProperties,
  type CollectionViewRecord, type DatabaseSubItems, type SubItemDisplay, type SubItemViewEdit } from '@topia/core/shared'
import type { SubItemCardRow, SubItemRow } from '../views/sub-item-layout.js'

export interface SubItemViewControls {
  config: DatabaseSubItems
  rows: ReadonlyMap<string, SubItemRow>
  openNewRecord: boolean
  onAdd: (parentId: string, initialProperties?: BlockProperties) => Promise<string>
  onPromote: (rowId: string) => Promise<void>
  onToggle: (rowId: string, collapsed: boolean) => void
}

export interface SubItemSettingsProps {
  enabled: boolean
  view: Pick<CollectionViewRecord, 'type' | 'format'>
  onToggle: (enabled: boolean) => Promise<void>
  onChange: (edit: SubItemViewEdit) => Promise<void>
}

export function SubItemSettings({ enabled, view, onToggle, onChange }: SubItemSettingsProps) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function update(write: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setError('')
    try { await write() }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setPending(false) }
  }
  const kind = subItemViewKind(view.type)
  const display = getSubItemDisplay(view)
  const field = 'w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs'
  return <div data-sub-item-settings className="space-y-2 p-1.5" aria-busy={pending}>
        <button type="button" aria-disabled={pending} onClick={() => void update(() => onToggle(!enabled))}
          className="w-full rounded px-2 py-1.5 text-left text-xs font-medium hover:bg-[var(--bg-hover)]">
          {enabled ? 'Turn off sub-items' : 'Turn on sub-items'}
        </button>
        {enabled && <>
          <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
            <span>Display</span>
            <select aria-label="Sub-item display" className={field} value={display} aria-disabled={pending}
              onChange={event => {
                const next = event.currentTarget.value as SubItemDisplay
                void update(() => onChange({ kind: 'display', display: next }))
              }}>
              <option value={kind}>{kind === 'card' ? 'Card property' : 'Nested in toggle'}</option>
              <option value="flat">Flattened list</option>
            </select>
          </label>
          {kind === 'nested' && <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
            <span>Include</span>
            <select aria-label="Sub-item filter" className={field} value={view.format.sub_items_filter ?? 'all'} aria-disabled={pending}
              onChange={event => {
                const filter = event.currentTarget.value as 'all' | 'parents' | 'children'
                void update(() => onChange({ kind: 'filter', filter }))
              }}>
              <option value="all">Parents and sub-items</option>
              <option value="parents">Parents only</option>
              <option value="children">Sub-items only</option>
            </select>
          </label>}
        </>}
        {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}

export function SubItemToggle({ row, onToggle, compact, title }: {
  row: SubItemRow; onToggle: (collapsed: boolean) => void; compact?: boolean; title?: string
}) {
  const Icon = row.expanded ? ChevronDown : ChevronRight
  return <div className="flex shrink-0 items-center" style={compact ? undefined : { paddingInlineStart: Math.min(row.depth, 12) * 15 }}>
    {row.children ? <button type="button" aria-expanded={row.expanded}
      title={title} aria-label={(row.expanded ? 'Collapse' : 'Expand') + ' sub-items' + (title ? ' of ' + title : '')}
      className="grid size-5 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
      onClick={event => { event.stopPropagation(); onToggle(row.expanded) }}><Icon size={14} aria-hidden /></button>
      : <span className="w-5" aria-hidden />}
  </div>
}

export function SubItemCardList({ rows, onOpen }: { rows: readonly SubItemCardRow[]; onOpen: (id: string, newTab?: boolean) => void }) {
  if (!rows.length) return null
  return <ul data-card-sub-items className="max-h-24 space-y-0.5 overflow-y-auto rounded border border-[var(--border-subtle)] p-1"
    aria-label="Sub-items" onClick={event => event.stopPropagation()} onDragStart={event => {
      event.preventDefault()
      event.stopPropagation()
    }}>
    {rows.map(({ row, depth }) => <li key={row.id} style={{ paddingInlineStart: Math.min(depth, 3) * 12 }}>
      <button type="button" data-card-sub-item={row.id} data-record-navigation-id={row.id}
        onClick={event => onOpen(row.id, requestsNewTab(event))}
        className="flex w-full min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
        <CornerDownRight size={12} aria-hidden className="shrink-0 text-[var(--text-muted)]" />
        <span className="truncate">{richTextToPlainText(row.properties.title) || 'Untitled'}</span>
      </button>
    </li>)}
  </ul>
}
