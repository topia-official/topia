import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, Database, Search, Table2, X } from 'lucide-react'
import type { LinkedDatabaseSource } from '@topia/core/shared'

interface Props {
  onLoad: () => Promise<LinkedDatabaseSource[]>
  onInsert: (collectionId: string, viewId?: string) => Promise<unknown>
  onClose: (inserted: boolean) => void
}

const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase()
const resultClass = 'flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--bg-hover)] aria-selected:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]'

export function LinkedDatabasePicker({ onLoad, onInsert, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const backdropPress = useRef(false)
  const titleId = useId()
  const resultsId = useId()
  const [sources, setSources] = useState<LinkedDatabaseSource[] | null>(null)
  const [source, setSource] = useState<LinkedDatabaseSource>()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const panel = dialog.current
    panel?.showModal()
    return () => { if (panel?.open) panel.close() }
  }, [])

  useEffect(() => {
    let live = true
    void onLoad().then(list => { if (live) setSources(list) }).catch(cause => {
      if (live) setError(cause instanceof Error ? cause.message : String(cause))
    })
    return () => { live = false }
  }, [onLoad])

  const terms = normalize(query).trim().split(/\s+/).filter(Boolean)
  const matched = sources?.filter(candidate => {
    const haystack = normalize([candidate.name, ...candidate.path].join(' '))
    return terms.every(term => haystack.includes(term))
  }) ?? []
  const views = source && [...source.views, { id: '', name: 'New table view', type: 'table' }]
  const focused = (index: number) => results.current?.querySelectorAll<HTMLButtonElement>('button')[index]

  useLayoutEffect(() => {
    if (source) focused(0)?.focus({ preventScroll: true })
    else input.current?.focus({ preventScroll: true })
  }, [source])

  function goBack() {
    if (busy.current) return
    setError('')
    setSource(undefined)
    setSelected(0)
  }

  function choose(candidate: LinkedDatabaseSource) {
    setError('')
    setSource(candidate)
    setSelected(0)
  }

  async function insert(viewId: string) {
    if (!source || busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      await onInsert(source.collectionId, viewId || undefined)
      onClose(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function navigate(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || busy.current) return
    const count = views?.length ?? matched.length
    if (!count) return
    if (event.key === 'Enter' && !source && event.target === input.current) {
      event.preventDefault()
      event.stopPropagation()
      if (matched[selected]) choose(matched[selected])
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      const direction = event.key === 'ArrowDown' ? 1 : -1
      const next = (selected + direction + count) % count
      setSelected(next)
      const button = focused(next)
      if (source) button?.focus({ preventScroll: true })
      button?.scrollIntoView({ block: 'nearest' })
    }
  }

  return <dialog ref={dialog} data-linked-db-picker aria-labelledby={titleId} aria-busy={pending}
    className="topia-dialog w-[460px] max-w-[calc(100vw-24px)]"
    onKeyDown={navigate}
    onCancel={event => {
      event.preventDefault()
      if (busy.current) return
      if (source) goBack()
      else onClose(false)
    }}
    onPointerDown={event => { backdropPress.current = event.button === 0 && event.target === event.currentTarget }}
    onClick={event => {
      if (backdropPress.current && event.target === event.currentTarget && !busy.current) onClose(false)
      backdropPress.current = false
    }}>
    <div className="flex min-w-0 flex-col">
      <header className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        {source && <button type="button" aria-label="Back to databases" onClick={goBack} disabled={pending}
          className="grid size-7 shrink-0 place-items-center rounded hover:bg-[var(--bg-hover)]"><ArrowLeft aria-hidden size={15} /></button>}
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-[14px] font-semibold">{source ? source.name : 'Link a database'}</h2>
        <button type="button" aria-label="Close" disabled={pending} onClick={() => onClose(false)}
          className="grid size-7 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"><X aria-hidden size={15} /></button>
      </header>
      {!source && <label className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5 text-[var(--text-muted)]">
        <Search aria-hidden size={15} />
        <input ref={input} role="combobox" aria-label="Search databases" aria-controls={resultsId} aria-expanded="true"
          aria-activedescendant={matched[selected] ? `${resultsId}-${selected}` : undefined}
          value={query} onChange={event => { setQuery(event.currentTarget.value); setSelected(0) }} placeholder="Search databases…"
          className="selectable-text min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-primary)] outline-none" />
      </label>}
      <div ref={results} id={resultsId} role={source ? 'group' : 'listbox'} aria-label={source ? 'Database views' : 'Databases'}
        className="topia-scroller max-h-[min(360px,55vh)] overflow-y-auto p-1.5">
        {views ? views.map(({ id, name, type }, index) => <button type="button" key={id} data-linked-source-view={id}
          aria-disabled={pending} onFocus={() => setSelected(index)} onClick={() => { void insert(id) }} className={resultClass}>
          <Table2 size={16} aria-hidden className="shrink-0 text-[var(--text-muted)]" />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {id && <span className="shrink-0 text-xs capitalize text-[var(--text-muted)]">{type}</span>}
        </button>) : matched.map((candidate, index) => <button type="button" role="option" key={candidate.collectionId}
          id={`${resultsId}-${index}`} aria-selected={selected === index} tabIndex={-1} data-linked-source={candidate.collectionId}
          onMouseEnter={() => setSelected(index)} onClick={() => choose(candidate)} className={resultClass}>
          {candidate.icon ? <span aria-hidden className="shrink-0"><PageIcon value={candidate.icon} /></span> : <Database size={16} aria-hidden className="shrink-0 text-[var(--text-muted)]" />}
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{candidate.name}</span>
            {candidate.path.length > 0 && <span className="truncate text-xs text-[var(--text-muted)]">{candidate.path.join(' / ')}</span>}
          </span>
        </button>)}
        {!source && !error && !matched.length && <p className="px-2.5 py-3 text-[13px] text-[var(--text-muted)]">
          {sources ? 'No matching databases' : 'Loading databases…'}
        </p>}
      </div>
      {error && <p role="alert" className="px-3 pb-2 text-[13px] text-[var(--accent-red)]">{error}</p>}
    </div>
  </dialog>
}
