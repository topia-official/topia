import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Layers3 } from 'lucide-react'
import type { PropertySchema, TableGrouping, TableGroupingPatch } from '@topia/core/shared'
import { PropertyPopover } from './PropertyPicker.js'

interface Props {
  properties: PropertySchema[]
  grouping?: TableGrouping
  onChange: (patch: TableGroupingPatch) => Promise<void>
}

const selectClass = 'h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[13px] focus-visible:outline-[var(--accent-blue)]'

export function TableGroupSettings({ properties, grouping, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const property = useRef<HTMLSelectElement>(null)
  const panelId = useId()

  useLayoutEffect(() => {
    if (open) property.current?.focus({ preventScroll: true })
  }, [open])

  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  async function change(patch: TableGroupingPatch) {
    if (active.current) return
    active.current = true
    setPending(true)
    setError('')
    try {
      await onChange(patch)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      active.current = false
      setPending(false)
    }
  }

  return <div className="relative">
    <button ref={trigger} type="button" data-layer-trigger title="Group table" aria-label="Group table"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => { setError(''); setOpen(!open) }}
      className={'grid size-7 place-items-center rounded hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-hover)] ' +
        (grouping ? 'text-[var(--accent-blue)]' : 'text-[var(--text-secondary)]')}>
      <Layers3 size={15} aria-hidden />
    </button>
    {open && <PropertyPopover kind="tableGroup" id={panelId} label="Group table" onClose={close} width={248}>
      <div className="space-y-3 p-2" aria-busy={pending}>
        <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span>Group by</span>
          <select ref={property} aria-label="Group by property" aria-disabled={pending} value={grouping?.property ?? ''}
            onChange={event => void change({ property: event.currentTarget.value || null })} className={selectClass}>
            <option value="">Ungrouped</option>
            {properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {grouping && <>
          <label className="flex items-center justify-between gap-2 text-[13px]">
            <span>Hide empty groups</span>
            <input type="checkbox" aria-label="Hide empty groups" aria-disabled={pending} checked={Boolean(grouping.hide_empty)}
              onChange={event => void change({ hide_empty: event.currentTarget.checked })} className="accent-[var(--accent-blue)]" />
          </label>
          <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
            <span>Group order</span>
            <select aria-label="Group order" aria-disabled={pending} value={grouping.sort ?? 'default'} className={selectClass}
              onChange={event => {
                const sort = event.currentTarget.value
                if (sort === 'ascending' || sort === 'descending' || sort === 'default') void change({ sort })
              }}>
              <option value="default">Default</option>
              <option value="ascending">Ascending</option>
              <option value="descending">Descending</option>
            </select>
          </label>
        </>}
        {error && <p role="alert" className="text-[12px] text-[var(--accent-red)]">{error}</p>}
      </div>
    </PropertyPopover>}
  </div>
}
