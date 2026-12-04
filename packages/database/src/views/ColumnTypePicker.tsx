import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, Search } from 'lucide-react'
import { CONVERTIBLE_PROPERTY_TYPES, type ConvertiblePropertyType, type PropertySchema } from '@topia/core/shared'
import type { ColumnActions } from './TableColumnHeader.js'
import { propertyIcons } from './property-icons.js'

const typeNames = {
  text: 'Text', number: 'Number', select: 'Select', multi_select: 'Multi-select', status: 'Status',
  date: 'Date', checkbox: 'Checkbox', url: 'URL', email: 'Email', phone_number: 'Phone'
} satisfies Record<ConvertiblePropertyType, string>

interface Props {
  property: PropertySchema
  actions: Pick<ColumnActions, 'previewType' | 'changeType'>
  onBack: () => void
  onApplied: () => void
}

export function ColumnTypePicker({ property, actions, onBack, onApplied }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const mounted = useRef(false)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [warning, setWarning] = useState<{ type: ConvertiblePropertyType; count: number; lossToken?: string }>()
  const matches = CONVERTIBLE_PROPERTY_TYPES.filter(type => typeNames[type].toLowerCase().includes(query.toLowerCase().trim()))

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useLayoutEffect(() => {
    const focusTarget = warning ? cancel : search
    focusTarget.current?.focus({ preventScroll: true })
  }, [warning])

  async function choose(type: ConvertiblePropertyType, allowLoss = false) {
    if (busy.current) return
    if (property.type === type) { onBack(); return }
    busy.current = true
    setPending(true)
    setError('')
    try {
      if (!allowLoss) {
        const preview = await actions.previewType(property.id, type)
        if (!mounted.current) return
        if (preview.valuesCleared) {
          setWarning({ type, count: preview.valuesCleared, lossToken: preview.lossToken })
          return
        }
      }
      await actions.changeType(property.id, type, allowLoss, allowLoss ? warning?.lossToken : undefined)
      if (mounted.current) onApplied()
    } catch (cause) {
      if (mounted.current) {
        setWarning(undefined)
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  return <div ref={root} aria-busy={pending} onKeyDown={event => {
    if (warning || pending || event.nativeEvent.isComposing) return
    const choices = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])
    const index = choices.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Enter' && document.activeElement === search.current && matches.length) {
      event.preventDefault()
      void choose(matches[0])
      return
    }
    if (!choices.length || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    const next = event.key === 'ArrowDown' ? (index + 1) % choices.length : (index <= 0 ? choices.length - 1 : index - 1)
    choices[next].focus({ preventScroll: true })
    choices[next].scrollIntoView({ block: 'nearest' })
  }}>
    <button type="button" onClick={onBack} className="flex w-full items-center gap-1 rounded px-1 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
      <ChevronLeft aria-hidden size={14} />{property.name}
    </button>
    {warning ? <div className="space-y-3 p-2">
      <div className="font-medium">Change to {typeNames[warning.type]}?</div>
      <p role="status" className="text-[var(--text-secondary)]">
        {warning.count === 1 ? '1 cell contains data' : warning.count + ' cells contain data'} that this type cannot keep. You can undo this change.
      </p>
      <div className="flex items-center justify-end gap-2">
        <button ref={cancel} type="button" onClick={onBack} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)]">Cancel</button>
        <button type="button" disabled={pending} onClick={() => void choose(warning.type, true)}
          className="rounded bg-[var(--accent-blue)] px-2 py-1 text-white disabled:opacity-50">Change type anyway</button>
      </div>
    </div> : <>
      <label className="my-1 flex items-center gap-1.5 rounded border border-[var(--border-subtle)] px-2 py-1 text-[var(--text-muted)]">
        <Search aria-hidden size={13} />
        <input ref={search} aria-label="Search property types" placeholder="Search types…" value={query}
          onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[var(--text-primary)] outline-none" />
      </label>
      <div role="menu" aria-label="Property types">
        {matches.map(type => {
          const Icon = propertyIcons[type]
          return <button key={type} type="button" role="menuitemradio" aria-checked={property.type === type} disabled={pending}
            onClick={() => void choose(type)} className="flex min-h-7 w-full items-center gap-2.5 rounded px-2 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]">
            <Icon aria-hidden size={15} className="text-[var(--text-secondary)]" />{typeNames[type]}
            {property.type === type && <Check aria-hidden size={14} className="ml-auto" />}
          </button>
        })}
        {!matches.length && <p role="status" className="px-2 py-1 text-[var(--text-muted)]">No matching types</p>}
      </div>
    </>}
    {error && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{error}</p>}
  </div>
}
