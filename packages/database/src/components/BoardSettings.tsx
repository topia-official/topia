import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Columns3 } from 'lucide-react'
import {
  applyTableOrder, getBoardGroups,
  type BoardSettingsEdit, type CollectionViewRecord, type PropertySchema
} from '@topia/core/shared'
import { getOptionDotClass } from './option-colors.js'
import { PropertyPopover } from './PropertyPicker.js'

interface Props {
  view: CollectionViewRecord
  property?: PropertySchema
  properties: PropertySchema[]
  onChange: (edit: BoardSettingsEdit) => Promise<void>
}

const selectClass = 'block h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[13px] focus-visible:outline-[var(--accent-blue)]'
const checkClass = 'size-3.5 shrink-0 accent-[var(--accent-blue)]'

export function BoardSettings({ view, property, properties, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const firstSelect = useRef<HTMLSelectElement>(null)
  const panelId = useId()
  const grouping = view.query.group_by?.property === property?.id ? view.query.group_by : undefined
  const groups = applyTableOrder(getBoardGroups(property), grouping ? view.format.board_group_order : undefined)
  const hidden = new Set(grouping ? view.format.board_hidden_groups : undefined)
  const colored = view.format.board_color_columns !== false
  const subGrouping = view.query.sub_group_by
  const subgroupOptions = properties.filter(item => item.id !== property?.id)
  const subgroupProperty = subgroupOptions.find(item => item.id === subGrouping?.property)

  useLayoutEffect(() => {
    if (open) firstSelect.current?.focus({ preventScroll: true })
  }, [open])

  async function change(edit: BoardSettingsEdit) {
    if (writing.current) return
    writing.current = true
    setPending(true)
    setError('')
    try { await onChange(edit) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally {
      writing.current = false
      setPending(false)
    }
  }

  return <div className="relative">
    <button ref={trigger} type="button" data-layer-trigger title="Board settings" aria-label="Board settings"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => { setOpen(!open); setError('') }}
      className="grid size-7 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-hover)]">
      <Columns3 size={15} aria-hidden />
    </button>
    {open && <PropertyPopover kind="boardSettings" id={panelId} label="Board settings" width={260}
      onClose={restoreFocus => {
        setOpen(false)
        if (restoreFocus) trigger.current?.focus({ preventScroll: true })
      }}>
      <div className="space-y-3 p-2" aria-busy={pending}>
        {property ? <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span>Group by</span>
          <select ref={firstSelect} aria-label="Group board by" aria-disabled={pending} value={property.id}
            onChange={event => void change({ kind: 'property', propertyId: event.currentTarget.value })} className={selectClass}>
            {properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label> : <p className="text-xs text-[var(--text-secondary)]">Add a Status or Select property to group this board.</p>}
        {subgroupOptions.length > 0 && <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span>Sub-group by</span>
          <select aria-label="Sub-group board by" aria-disabled={pending} value={subgroupProperty?.id ?? ''}
            onChange={event => void change({ kind: 'subgroup', propertyId: event.currentTarget.value || null })} className={selectClass}>
            <option value="">None</option>
            {subgroupOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {subgroupProperty && <label className="flex items-center justify-between gap-2">
          Hide empty sub-groups
          <input type="checkbox" aria-label="Hide empty sub-groups" aria-disabled={pending} checked={Boolean(subGrouping?.hide_empty)} className={checkClass}
            onChange={event => void change({ kind: 'subgroup_hide_empty', propertyId: subgroupProperty.id, hidden: event.currentTarget.checked })} />
        </label>}
        <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span>Card size</span>
          <select aria-label="Card size" aria-disabled={pending} value={view.format.card_size ?? 'medium'}
            onChange={event => {
              const size = event.currentTarget.value
              if (size === 'small' || size === 'medium' || size === 'large') void change({ kind: 'size', size })
            }} className={selectClass}>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </label>
        {property && <>
          <label className="flex items-center justify-between gap-2">
            Hide empty groups
            <input type="checkbox" aria-label="Hide empty groups" aria-disabled={pending} checked={Boolean(grouping?.hide_empty)} className={checkClass}
              onChange={event => void change({ kind: 'hide_empty', propertyId: property.id, hidden: event.currentTarget.checked })} />
          </label>
          <label className="flex items-center justify-between gap-2">
            Color columns
            <input type="checkbox" aria-label="Color columns" aria-disabled={pending} checked={colored} className={checkClass}
              onChange={event => void change({ kind: 'color', enabled: event.currentTarget.checked })} />
          </label>
          <fieldset className="min-w-0 space-y-1 border-t border-[var(--border-subtle)] pt-1">
            <legend className="pr-2 text-xs text-[var(--text-secondary)]">Visible groups</legend>
            {groups.map(group => <label key={group.id} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-[var(--bg-hover)]">
              <span className={'size-1.5 shrink-0 rounded-full ' + getOptionDotClass(group.color)} aria-hidden />
              <span className="min-w-0 flex-1 truncate" title={group.label}>{group.label}</span>
              <input type="checkbox" aria-label={`Show ${group.label} group`} aria-disabled={pending}
                checked={!hidden.has(group.id)} className={checkClass}
                onChange={event => void change({ kind: 'visibility', propertyId: property.id, groupId: group.id, hidden: !event.currentTarget.checked })} />
            </label>)}
          </fieldset>
        </>}
        {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
      </div>
    </PropertyPopover>}
  </div>
}
