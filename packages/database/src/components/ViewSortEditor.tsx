import { useId, useLayoutEffect, useRef, useState } from 'react'
import { GripVertical, Plus, X } from 'lucide-react'
import type { PropertySchema, SortRule } from '@topia/core/shared'
import { PropertyPopover } from './PropertyPicker.js'

interface Props {
  original: SortRule[]
  draft: SortRule[]
  properties: PropertySchema[]
  onPreview: (rules: SortRule[]) => void
  onApply: (rules: SortRule[], expected: SortRule[]) => Promise<void>
  onReload: () => Promise<SortRule[]>
  onClose: (restoreFocus: boolean) => void
}

const button = 'rounded px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline disabled:opacity-40'
const field = 'h-7 min-w-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1 text-[12px]'

export function ViewSortEditor({ original, draft, properties, onPreview, onApply, onReload, onClose }: Props) {
  const id = useId()
  const [expected, setExpected] = useState(original)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const mounted = useRef(false)
  const panel = useRef<HTMLFieldSetElement>(null)
  const dragSource = useRef<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const focusRequest = useRef<{ index: number; control: 'select' | 'button' } | null>(null)
  const unused = properties.find(prop => !draft.some(rule => rule.property === prop.id))
  const used = new Set(draft.map(rule => rule.property))
  // Imported views can contain a rule for a removed property. Preserve it until explicitly edited.
  const valid = draft.every(rule => expected.includes(rule) || (
    properties.some(prop => prop.id === rule.property) &&
    draft.filter(other => other.property === rule.property).length === 1
  ))
  const changed = draft.length !== expected.length || draft.some((rule, i) =>
    rule.property !== expected[i].property || rule.direction !== expected[i].direction)

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useLayoutEffect(() => {
    const request = focusRequest.current
    if (!request) return
    focusRequest.current = null
    const target = panel.current?.querySelectorAll('[data-sort-row]')[request.index]?.querySelector<HTMLElement>(request.control)
      ?? panel.current?.querySelector<HTMLButtonElement>('[data-add-sort]')
    target?.focus()
  }, [draft])

  function move(from: number, to: number, focus: boolean) {
    if (from === to || to < 0 || to >= draft.length || !draft[from]) return
    const next = draft.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    if (focus) focusRequest.current = { index: to, control: 'button' }
    onPreview(next)
  }

  async function submit(reload: boolean) {
    if (busy.current || (!reload && (!valid || !changed))) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      if (reload) {
        const latest = await onReload()
        if (mounted.current) {
          setExpected(latest)
          onPreview(latest)
        }
      } else {
        await onApply(draft, expected)
        if (mounted.current) onClose(true)
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  return <PropertyPopover id={id} width={350} kind="sort" label="View sorts" onClose={restore => { if (!busy.current) onClose(restore) }}>
    <fieldset ref={panel} disabled={pending} aria-busy={pending} className="min-w-0">
      <legend className="px-2 py-1 font-medium">Sort by</legend>
      {draft.map((rule, index) => <div key={index} data-sort-row={rule.property}
        className={'flex items-center gap-1 border-y px-1 py-1 ' +
          (dropAt === index ? 'border-t-[var(--accent-blue)]' : 'border-t-transparent') +
          (index === draft.length - 1 && dropAt === draft.length ? ' border-b-[var(--accent-blue)]' : ' border-b-transparent')}
        onDragOver={e => {
          if (dragSource.current === null) return
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = 'move'
          const rect = e.currentTarget.getBoundingClientRect()
          setDropAt(e.clientY < rect.top + rect.height / 2 ? index : index + 1)
        }}
        onDrop={e => {
          const from = dragSource.current
          if (from === null) return
          e.preventDefault()
          e.stopPropagation()
          const rect = e.currentTarget.getBoundingClientRect()
          const insertion = e.clientY < rect.top + rect.height / 2 ? index : index + 1
          dragSource.current = null
          setDropAt(null)
          move(from, insertion > from ? insertion - 1 : insertion, true)
        }}>
        <button type="button" draggable={!pending} aria-label="Move sort" aria-keyshortcuts="ArrowUp ArrowDown"
          title="Drag to reorder · ↑ / ↓" className={button + ' cursor-grab px-0.5!'}
          onKeyDown={e => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            e.stopPropagation()
            move(index, index + (e.key === 'ArrowUp' ? -1 : 1), true)
          }}
          onDragStart={e => {
            e.stopPropagation()
            dragSource.current = index
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('application/x-topia-sort', rule.property)
            e.dataTransfer.setDragImage(e.currentTarget.parentElement!, 12, 12)
          }}
          onDragEnd={e => { e.stopPropagation(); dragSource.current = null; setDropAt(null) }}>
          <GripVertical size={14} />
        </button>
        <select aria-label="Sort property" className={field + ' flex-1'} value={rule.property} onChange={e => {
          const property = e.target.value
          if (!draft.some((other, i) => i !== index && other.property === property)) {
            onPreview(draft.map((r, i) => i === index ? { property, direction: r.direction === 'descending' ? 'descending' : 'ascending' } : r))
          }
        }}>
          {!properties.some(prop => prop.id === rule.property) && <option value={rule.property} disabled>Missing property</option>}
          {properties.map(prop => <option key={prop.id} value={prop.id} disabled={prop.id !== rule.property && used.has(prop.id)}>{prop.name}</option>)}
        </select>
        <select aria-label="Sort direction" className={field} value={rule.direction} onChange={e => {
          const direction = e.target.value === 'descending' ? 'descending' : 'ascending'
          onPreview(draft.map((r, i) => i === index ? { property: r.property, direction } : r))
        }}>
          {!['ascending', 'descending'].includes(rule.direction) && <option value={rule.direction} disabled>Custom order</option>}
          <option value="ascending">Ascending</option><option value="descending">Descending</option>
        </select>
        <button type="button" aria-label="Remove sort" className={button + ' px-1!'} onClick={() => {
          focusRequest.current = { index: Math.min(index, draft.length - 2), control: 'select' }
          onPreview(draft.filter((_, i) => i !== index))
        }}><X size={14} /></button>
      </div>)}
      <button type="button" data-add-sort="" disabled={!unused} className={button + ' my-1 flex items-center gap-1'} onClick={() => {
        if (!unused) return
        focusRequest.current = { index: draft.length, control: 'select' }
        onPreview([...draft, { property: unused.id, direction: 'ascending' }])
      }}><Plus size={14} />Add sort</button>
      {error && <div className="px-2 pb-2"><p role="alert" className="break-words">{error}</p>
        <button type="button" className={button} onClick={() => void submit(true)}>Reload sorts</button>
      </div>}
      <div className="sticky bottom-0 flex justify-end gap-1 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] pt-1.5">
        <button type="button" className={button} onClick={() => onClose(true)}>Cancel</button>
        <button type="button" disabled={!valid || !changed} className="rounded bg-[var(--accent-blue)] px-2 py-1 text-white disabled:opacity-40" onClick={() => void submit(false)}>Apply</button>
      </div>
    </fieldset>
  </PropertyPopover>
}
