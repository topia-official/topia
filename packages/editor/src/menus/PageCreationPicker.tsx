import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Database, FileText, FolderRoot, Search, X } from 'lucide-react'
import type { CreateReferencedSubpageResult, PageCreationDestination, PageCreationLocation } from '@topia/core/shared'

interface Props {
  title: string
  onSearch: (query: string) => Promise<PageCreationLocation[]>
  onSelect: (destination: PageCreationDestination) => Promise<CreateReferencedSubpageResult>
  onClose: (result?: CreateReferencedSubpageResult) => void
}

const kinds = { space: '工作区根目录', page: '页面', database: '数据库' }
const icons = { space: FolderRoot, page: FileText, database: Database }

export function PageCreationPicker({ title, onSearch, onSelect, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const backdrop = useRef(false)
  const headingId = useId()
  const resultsId = useId()
  const [query, setQuery] = useState('')
  const [response, setResponse] = useState<{ query: string; locations?: PageCreationLocation[] }>()
  const [selected, setSelected] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const current = response?.query === query.trim() ? response : undefined
  const locations = current?.locations

  useLayoutEffect(() => {
    const panel = dialog.current
    panel?.showModal()
    input.current?.focus({ preventScroll: true })
    return () => { if (panel?.open) panel.close() }
  }, [])

  useEffect(() => {
    let live = true
    const term = query.trim()
    const timer = setTimeout(() => {
      void onSearch(term).then(locations => {
        if (live) { setResponse({ query: term, locations }); setSelected(0) }
      }, () => { if (live) setResponse({ query: term }) })
    }, 50)
    return () => { live = false; clearTimeout(timer) }
  }, [onSearch, query])

  function close(result?: CreateReferencedSubpageResult) {
    dialog.current?.close()
    onClose(result)
  }

  async function choose(location: PageCreationLocation) {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      const result = await onSelect({ type: location.type, id: location.id })
      if (dialog.current?.open) close(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      input.current?.focus({ preventScroll: true })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return <dialog ref={dialog} data-page-creation-picker="" className="topia-dialog w-[440px] max-w-[calc(100vw-24px)]"
    aria-labelledby={headingId} aria-busy={saving}
    onCancel={event => { event.preventDefault(); if (!busy.current) close() }}
    onPointerDown={event => { backdrop.current = event.button === 0 && event.target === event.currentTarget }}
    onClick={event => {
      if (backdrop.current && event.target === event.currentTarget && !busy.current) close()
      backdrop.current = false
    }}>
    <div className="flex min-w-0 flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-3.5 py-3">
        <div className="min-w-0">
          <h2 id={headingId} className="text-sm font-semibold">选择新页面的位置</h2>
          <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]" title={title}>{title}</div>
        </div>
        <button type="button" aria-label="关闭位置选择" disabled={saving} onClick={() => close()}
          className="grid size-6 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"><X size={15} /></button>
      </header>
      <label className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 text-[var(--text-muted)]">
        <Search size={15} aria-hidden />
        <input ref={input} role="combobox" autoComplete="off" aria-label="搜索页面或数据库" aria-expanded="true" aria-controls={resultsId}
          aria-activedescendant={locations?.[selected] ? `${resultsId}-${selected}` : undefined} readOnly={saving}
          placeholder="搜索页面或数据库…" value={query}
          onChange={event => { setQuery(event.currentTarget.value); setSelected(0); setError('') }}
          onKeyDown={event => {
            if (busy.current || event.nativeEvent.isComposing || event.keyCode === 229 || !locations?.length) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const next = (selected + (event.key === 'ArrowDown' ? 1 : -1) + locations.length) % locations.length
              setSelected(next)
              results.current?.children[next]?.scrollIntoView({ block: 'nearest' })
            } else if (event.key === 'Enter' && locations[selected]) {
              event.preventDefault()
              void choose(locations[selected])
            }
          }}
          className="selectable-text min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-primary)] outline-none" />
      </label>
      <div ref={results} id={resultsId} role="listbox" aria-label="可用位置"
        className="topia-scroller max-h-[min(340px,50vh)] overflow-y-auto p-1.5">
        {locations?.map((location, index) => {
          const Icon = icons[location.type]
          return <button type="button" role="option" key={`${location.type}:${location.id}`} id={`${resultsId}-${index}`}
            aria-selected={index === selected} tabIndex={-1} aria-disabled={saving} data-destination-id={location.id}
            onMouseEnter={() => setSelected(index)} onMouseDown={event => event.preventDefault()} onClick={() => void choose(location)}
            className="flex w-full min-w-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] aria-selected:bg-[var(--bg-hover)]">
            {location.icon ? <span aria-hidden className="shrink-0"><PageIcon value={location.icon} /></span> : <Icon size={16} aria-hidden className="shrink-0 text-[var(--text-muted)]" />}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{location.title}</span>
              {location.path.length > 0 && <span className="truncate text-xs text-[var(--text-muted)]">{location.path.join(' / ')}</span>}
            </span>
            <span className="shrink-0 text-[11px] text-[var(--text-muted)]">{kinds[location.type]}</span>
          </button>
        })}
        {!locations?.length && <div role="status" className="px-2.5 py-3 text-[13px] text-[var(--text-muted)]">
          {!current ? '正在查找位置…' : !locations ? '无法查找位置' : '没有匹配的位置'}
        </div>}
      </div>
      {error && <div role="alert" className="px-3.5 pb-2 text-[13px] text-[var(--accent-red)]">{error}</div>}
    </div>
  </dialog>
}
