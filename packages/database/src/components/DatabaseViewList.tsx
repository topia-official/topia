import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, Ellipsis, Search, Table2 } from 'lucide-react'
import type { CollectionViewRecord } from '@topia/core/shared'
import { VIEW_TYPES } from '../database-view-types.js'
import { useViewPopover } from './use-view-popover.js'

interface Props {
  views: CollectionViewRecord[]
  selectedId: string
  anchor: HTMLButtonElement
  onClose: (restoreFocus: boolean) => void
  onSelect: (id: string) => void
  onManage: (id: string) => void
}

export function DatabaseViewList({ views, selectedId, anchor, onClose, onSelect, onManage }: Props) {
  const panel = useViewPopover(anchor, onClose)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = views.filter(view => view.name.toLowerCase().includes(term))

  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }) }, [])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const inSearch = event.target === search.current
    if (inSearch && event.key === 'Enter') {
      if (!matches.length) return
      event.preventDefault()
      event.stopPropagation()
      const option = term ? matches[0] : matches.find(view => view.id === selectedId) ?? matches[0]
      onSelect(option.id)
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) ||
        (inSearch && ['Home', 'End'].includes(event.key))) return
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-view-list-select]'))
    if (!options.length) return
    event.preventDefault()
    event.stopPropagation()
    const row = event.target instanceof Element ? event.target.closest('li') : null
    const current = options.findIndex(option => row?.contains(option))
    let next = current
    if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = options.length - 1
    else if (event.key === 'ArrowDown') next = Math.min(options.length - 1, current + 1)
    else next = inSearch ? options.length - 1 : current - 1
    if (next < 0) search.current?.focus()
    else options[next].focus()
  }

  return (
    <div ref={panel} popover="manual" role="dialog" aria-label="Database views" data-db-popup="viewList"
      onKeyDown={navigate}
      className="fixed inset-auto m-0 w-64 max-w-[calc(100vw-12px)] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--text-primary)] shadow-xl">
      <label className="mx-0.5 mb-1 flex items-center gap-2 rounded-md border border-[var(--border-subtle)] px-2 focus-within:border-[var(--accent-blue)]">
        <Search size={14} aria-hidden className="shrink-0 text-[var(--text-muted)]" />
        <input ref={search} aria-label="Find a view" placeholder="Find a view" value={query} onChange={event => setQuery(event.target.value)}
          className="selectable-text min-w-0 flex-1 bg-transparent py-1.5 outline-none" />
      </label>
      <ul className="max-h-[min(19rem,calc(100dvh-5rem))] overflow-y-auto rounded">
        {matches.map(view => {
          const Icon = VIEW_TYPES.find(type => type.type === view.type)?.icon ?? Table2
          const selected = selectedId === view.id
          return <li key={view.id} className="flex min-w-0 items-center">
            <button type="button" aria-current={selected ? 'true' : undefined} data-view-list-select={view.id}
              onClick={() => onSelect(view.id)} title={view.name}
              className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded px-2 py-1 text-left outline-none hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-active)]">
              <Icon size={14} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
              <span className="min-w-0 flex-1 truncate">{view.name}</span>
              {selected && <Check size={14} aria-hidden className="shrink-0 text-[var(--accent-blue)]" />}
            </button>
            <button type="button" aria-label={'Options for ' + view.name} onClick={() => onManage(view.id)}
              className="shrink-0 rounded p-1.5 text-[var(--text-secondary)] outline-none hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-active)]">
              <Ellipsis size={16} aria-hidden />
            </button>
          </li>
        })}
      </ul>
      {!matches.length && <p role="status" className="px-2 py-1 text-[var(--text-muted)]">No matching views</p>}
    </div>
  )
}
