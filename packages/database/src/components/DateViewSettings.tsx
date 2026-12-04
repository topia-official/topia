import { useId, useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, Check } from 'lucide-react'
import type { PropertySchema } from '@topia/core/shared'
import { PropertyPopover } from './PropertyPicker.js'

interface Props {
  properties: PropertySchema[]
  activeId: string
  onChoose: (id: string) => Promise<void>
}

export function DateViewSettings({ properties, activeId, onChoose }: Props) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const popupId = useId()
  const name = properties.find(property => property.id === activeId)?.name

  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({preventScroll: true})
  }, [open])
  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({preventScroll: true})
  }
  async function select(id: string) {
    if (busy.current) return
    if (id === activeId) { close(true); return }
    busy.current = true
    setPending(true)
    setError('')
    try {
      await onChoose(id)
      close(Boolean(menu.current?.contains(document.activeElement)))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return <div className="relative">
    <button ref={trigger} type="button" data-layer-trigger aria-label="Choose date property"
      title={'Date property · ' + name} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined}
      onClick={() => { setError(''); setOpen(!open) }}
      className="grid size-7 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-hover)]">
      <CalendarDays size={15} aria-hidden />
    </button>
    {open && <PropertyPopover kind="dateViewSettings" id={popupId} label="Choose date property" onClose={close}>
      <div className="px-2 pb-1 pt-0.5 text-xs font-medium text-[var(--text-secondary)]">Date property</div>
      <div ref={menu} role="menu" aria-label="Date properties" aria-busy={pending}
        onKeyDown={e => {
          if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return
          e.preventDefault()
          e.stopPropagation()
          const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'))
          const index = items.indexOf(document.activeElement as HTMLButtonElement)
          let next = 0
          if (e.key === 'End') next = items.length - 1
          if (e.key === 'ArrowDown') next = (index + 1) % items.length
          if (e.key === 'ArrowUp') next = index <= 0 ? items.length - 1 : index - 1
          items[next]?.focus()
        }}>
        {properties.map(property => <button key={property.id} type="button" role="menuitemradio"
          data-property-id={property.id} aria-label={property.name} aria-checked={activeId === property.id}
          aria-disabled={pending} onClick={() => void select(property.id)}
          className="flex h-7 w-full items-center gap-2 rounded px-2 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]">
          <CalendarDays aria-hidden size={14} className="shrink-0 text-[var(--text-muted)]" />
          <span className="min-w-0 flex-1 truncate">{property.name}</span>
          {activeId === property.id && <Check aria-hidden size={14} className="shrink-0" />}
        </button>)}
      </div>
      {error && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{error}</p>}
    </PropertyPopover>}
  </div>
}
