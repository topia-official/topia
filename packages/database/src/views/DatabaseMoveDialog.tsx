import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, CornerUpRight, Search, Table2, X } from 'lucide-react'
import type { DatabaseRowMovePreview, LinkedDatabaseSource } from '@topia/core/shared'

interface Props {
  sourceId: string
  load: () => Promise<LinkedDatabaseSource[]>
  preview: (destination: string) => Promise<DatabaseRowMovePreview>
  move: (destination: string, token: string) => Promise<void>
  onClose: () => void
}

const quietButton = 'rounded px-2 py-1.5 text-[13px] hover:bg-[var(--bg-hover)] disabled:opacity-40'

export function DatabaseMoveDialog({ sourceId, load, preview, move, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const review = useRef<HTMLButtonElement>(null)
  const backdrop = useRef(false)
  const inFlight = useRef(false)
  const titleId = useId()
  const listId = useId()
  const [sources, setSources] = useState<LinkedDatabaseSource[]>()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [pending, setPending] = useState(false)
  const [destination, setDestination] = useState<LinkedDatabaseSource>()
  const [summary, setSummary] = useState<DatabaseRowMovePreview>()
  const [error, setError] = useState('')
  const needle = query.trim().toLocaleLowerCase()
  const matches = sources?.filter(source => !needle || [source.name, ...source.path].some(value => value.toLocaleLowerCase().includes(needle))) ?? []
  const active = matches.length ? Math.min(index, matches.length - 1) : -1

  useLayoutEffect(() => { dialog.current?.showModal() }, [])
  useLayoutEffect(() => {
    if (!destination) search.current?.focus({ preventScroll: true })
    else if (summary && !pending) review.current?.focus({ preventScroll: true })
  }, [destination, summary, pending])
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active, listId])
  useEffect(() => {
    let alive = true
    void load().then(values => {
      if (alive) setSources(values.filter(source => source.collectionId !== sourceId))
    }).catch(reason => {
      if (alive) { setSources([]); setError(String(reason instanceof Error ? reason.message : reason)) }
    })
    return () => { alive = false }
  }, [load, sourceId])

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { inFlight.current = false; setPending(false) }
  }

  function choose(target: LinkedDatabaseSource) {
    void run(async () => {
      setDestination(target)
      setSummary(await preview(target.collectionId))
    })
  }

  function close() { if (!inFlight.current) onClose() }

  return <dialog ref={dialog} aria-labelledby={titleId} data-database-move-dialog
    className="topia-dialog w-[min(480px,calc(100vw-24px))]"
    onCancel={event => { event.preventDefault(); close() }}
    onPointerDown={event => { backdrop.current = event.target === event.currentTarget }}
    onClick={event => { if (backdrop.current && event.target === event.currentTarget) close(); backdrop.current = false }}>
    <div aria-busy={pending}>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
        <h2 id={titleId} className="flex items-center gap-2 text-sm font-semibold"><CornerUpRight size={15} aria-hidden />Move records</h2>
        <button type="button" className={quietButton} aria-label="Close move dialog" disabled={pending} onClick={close}><X size={15} aria-hidden /></button>
      </div>
      {!destination ? <>
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2 text-[var(--text-secondary)]">
          <Search size={15} aria-hidden />
          <input ref={search} role="combobox" aria-label="Search destination databases" aria-expanded="true" aria-controls={listId}
            aria-activedescendant={active >= 0 ? listId + '-' + active : undefined}
            placeholder="Search databases…" value={query} onChange={event => { setQuery(event.currentTarget.value); setIndex(0) }}
            className="selectable-text flex-1 bg-transparent text-[13px] text-[var(--text-primary)] outline-none"
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229 || active < 0) return
              if (event.key === 'Enter') { event.preventDefault(); choose(matches[active]) }
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault()
                setIndex((active + (event.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length)
              }
            }} />
        </div>
        <div id={listId} role="listbox" aria-label="Destination databases" className="topia-scroller max-h-72 overflow-y-auto p-1.5">
          {matches.map((item, i) => <button key={item.collectionId} id={listId + '-' + i}
            type="button" role="option" aria-selected={i === active} tabIndex={-1} data-move-destination={item.collectionId}
            className={'flex min-h-9 w-full items-center gap-2 rounded px-2 py-1 text-left ' + (i === active ? 'bg-[var(--bg-hover)]' : '')}
            onPointerMove={() => setIndex(i)} onClick={() => choose(item)}>
            <span className="shrink-0 text-[var(--text-secondary)]">{<PageIcon value={item.icon} fallback={<Table2 size={15} aria-hidden />} />}</span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[13px]">{item.name || 'Untitled database'}</span>
              {item.path.length > 0 && <span className="block truncate text-xs text-[var(--text-muted)]">{item.path.join(' / ')}</span>}
            </span>
          </button>)}
          {!matches.length && <p className="p-3 text-center text-[13px] text-[var(--text-muted)]">{sources ? 'No matching databases' : 'Loading databases…'}</p>}
        </div>
      </> : <div className="space-y-3 p-4" data-database-move-review>
        <p className="text-sm">{destination.name || 'Untitled database'}</p>
        {summary ? <div className="space-y-1.5 text-[13px] text-[var(--text-secondary)]">
          <p>{summary.recordCount === 1 ? '1 record will move' : `${summary.recordCount} records will move`}, with their page contents.</p>
          {!!summary.unmatchedProperties.length && <p data-move-unmatched>Fields without a compatible destination value: {summary.unmatchedProperties.join(', ')}</p>}
          {!!summary.detachedLinks && <p data-move-detached>{summary.detachedLinks === 1 ? '1 existing link will be removed.' : `${summary.detachedLinks} existing links will be removed.`}</p>}
        </div> : pending ? <p className="text-[13px] text-[var(--text-muted)]">Checking records…</p> : null}
        <div className="flex justify-between gap-2">
          <button type="button" disabled={pending} className={quietButton + ' flex items-center gap-1.5'} onClick={() => {
            setDestination(undefined); setSummary(undefined); setError('')
          }}><ArrowLeft size={14} aria-hidden />Back</button>
          <button ref={review} type="button" disabled={!summary || pending} data-confirm-database-move
            onClick={() => { if (summary) void run(() => move(destination.collectionId, summary.token)) }}
            className="rounded bg-[var(--accent-blue)] px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-40">Move records</button>
        </div>
      </div>}
      {error && <p role="alert" className="px-4 pb-3 text-[13px] text-[var(--accent-red)]">{error}</p>}
    </div>
  </dialog>
}
