import { PageIcon } from '@topia/core/page-icon'
import { useRef, useState } from 'react'
import { ArrowUpRight, FileText, Minus } from 'lucide-react'
import { requestsNewTab, richTextToPlainText, type BlockRecord } from '@topia/core/shared'
import { PickerChoices } from './PropertyPicker.js'

export function relationIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string'))] : []
}

function pageLabel(row: BlockRecord | undefined) {
  return row?.alive ? richTextToPlainText(row.properties.title) || 'Untitled' : 'Unavailable page'
}

export function RelationChoices({ row, propertyId, label, targetCollection, relatedRows, onSetLink, onChange, onOpenRow, onClose }: {
  row: BlockRecord
  propertyId: string
  label: string
  targetCollection?: string
  relatedRows: Record<string, BlockRecord>
  onSetLink?: (id: string, linked: boolean) => Promise<BlockRecord>
  onChange?: (ids: string[]) => void
  onOpenRow?: (id: string, newTab?: boolean) => void
  onClose: (restoreFocus: boolean) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const running = useRef(new Map<string, boolean>())
  const writing = useRef(new Set<string>())
  const acknowledged = useRef<BlockRecord | undefined>(undefined)
  const [, refresh] = useState(0)
  const [error, setError] = useState('')

  function getSelection() {
    const last = acknowledged.current
    const snapshot = last && last.version > row.version ? last : row
    const next = new Set(relationIds(snapshot.properties[propertyId]))
    for (const [id, linked] of running.current) {
      if (linked) next.add(id)
      else next.delete(id)
    }
    return next
  }

  const selected = getSelection()
  const candidates = Object.values(relatedRows).filter(candidate => candidate.alive && candidate.parent_table === 'collection' &&
    candidate.parent_id === targetCollection && !selected.has(candidate.id))
  function focusSearch() {
    root.current?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus({ preventScroll: true })
  }

  async function change(id: string, linked: boolean) {
    setError('')
    if (!linked) focusSearch()
    if (!onSetLink) {
      const next = getSelection()
      if (linked) next.add(id)
      else next.delete(id)
      onChange?.([...next])
      return
    }
    running.current.set(id, linked)
    refresh(value => value + 1)
    if (writing.current.has(id)) return
    writing.current.add(id)
    try {
      // An add followed by a remove of the same record must keep the last choice.
      while (running.current.has(id)) {
        const desired = running.current.get(id)!
        const latest = await onSetLink(id, desired)
        if (!acknowledged.current || latest.version >= acknowledged.current.version) acknowledged.current = latest
        if (running.current.get(id) === desired) running.current.delete(id)
      }
    } catch (cause) {
      running.current.delete(id)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      writing.current.delete(id)
      refresh(value => value + 1)
    }
  }

  const linkedRecords = selected.size > 0 && <div role="group" aria-label="Linked records" className="mb-1 border-b border-[var(--border-subtle)] pb-1 pt-1">
    <div className="px-1.5 pb-1 text-xs text-[var(--text-muted)]">Linked records</div>
    <div className="max-h-40 overflow-y-auto">
      {[...selected].map(id => {
        const target = relatedRows[id]
        const title = pageLabel(target)
        return <div key={id} data-related-record={id} className="flex min-w-0 items-center gap-1 rounded px-1 hover:bg-[var(--bg-hover)]">
          {target?.alive && onOpenRow ? <button type="button" aria-label={`Open ${title}`}
            onClick={event => { onClose(false); onOpenRow(id, requestsNewTab(event)) }}
            className="flex h-7 min-w-0 flex-1 items-center justify-between gap-1 rounded px-1 text-left hover:bg-[var(--bg-active)]">
            <span className="truncate">{title}</span><ArrowUpRight size={13} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
          </button> : <span className="min-w-0 flex-1 truncate px-1 text-xs">{title}</span>}
          <button type="button" aria-label={`Remove ${title}`}
            onMouseDown={event => event.preventDefault()} onClick={() => void change(id, false)}
            className="grid size-6 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--accent-red)]">
            <Minus size={14} aria-hidden />
          </button>
        </div>
      })}
    </div>
  </div>

  return <div ref={root}>
    <PickerChoices label={label} multiple afterSearch={linkedRecords} choices={candidates.map(candidate => ({
      id: candidate.id, label: pageLabel(candidate), selected: false,
      content: <span className="inline-flex min-w-0 items-center gap-1.5">
        {<PageIcon value={candidate.format.page_icon} fallback={<FileText size={13} className="shrink-0 text-[var(--text-muted)]" aria-hidden />} />}
        <span className="truncate">{pageLabel(candidate)}</span>
      </span>
    }))} resetSearchOnChoose choose={id => void change(id, true)} />
    {error && <p role="alert" className="px-1.5 py-1 text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}
