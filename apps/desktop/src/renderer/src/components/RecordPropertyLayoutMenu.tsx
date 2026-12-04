import { Fragment, useId, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { GripVertical, Pin, SlidersHorizontal } from 'lucide-react'
import { PropertyPopover } from '@topia/database'
import { MAX_PINNED_RECORD_PROPERTIES, type PropertySchema, type RecordPropertyLayoutEdit, type RecordPropertyLayoutEntry,
  type RecordPropertyVisibility } from '@topia/core/shared'

export type RecordPropertyItem = RecordPropertyLayoutEntry & { property: PropertySchema }

interface Props {
  items: RecordPropertyItem[]
  onChange: (edit: RecordPropertyLayoutEdit) => Promise<void>
}

const PROPERTY_MIME = 'application/x-topia-record-property'

export function RecordPropertyLayoutMenu({ items, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [drop, setDrop] = useState<{ propertyId: string; side: 'before' | 'after' }>()
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const inFlight = useRef(false)
  const dragged = useRef<Pick<RecordPropertyLayoutEntry, 'propertyId' | 'pinned'> | undefined>(undefined)
  const restoreControl = useRef<{ propertyId: string; control: 'move' | 'pin' } | undefined>(undefined)
  const id = useId()
  const pinnedItems = items.filter(item => item.pinned)
  const ordered = [...pinnedItems, ...items.filter(item => !item.pinned)]

  useLayoutEffect(() => {
    if (busy || !open || !restoreControl.current) return
    const { propertyId, control } = restoreControl.current
    restoreControl.current = undefined
    if (document.activeElement !== document.body) return
    list.current?.querySelector<HTMLElement>(`[data-record-property-layout="${CSS.escape(propertyId)}"] [data-record-property-${control}]`)
      ?.focus({ preventScroll: true })
  }, [busy, items, open])

  function close(restoreFocus: boolean) {
    restoreControl.current = undefined
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  async function change(edit: RecordPropertyLayoutEdit) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await onChange(edit)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  function sideAt(event: DragEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
  }

  function endDrag() {
    dragged.current = undefined
    setDrop(undefined)
  }

  return <div className="absolute -top-3 right-0">
    <button type="button" ref={trigger} data-layer-trigger title="Customize properties" aria-label="Customize properties"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { setError(''); setOpen(current => !current) }}
      className="grid size-7 place-items-center rounded-md bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)] aria-expanded:bg-[var(--bg-hover)]">
      <SlidersHorizontal size={14} aria-hidden />
    </button>
    {open && <PropertyPopover kind="recordPropertyLayout" label="Customize properties" id={id} width={348} onClose={close}>
      <div className="px-2 py-1.5 text-[12px] font-medium text-[var(--text-secondary)]">All records in this database</div>
      <div ref={list} role="list" aria-label="Property pins, order and visibility" aria-busy={busy}>
        {ordered.map(({ property, propertyId, visibility, pinned }, index) => {
          const pinLimitReached = !pinned && pinnedItems.length >= MAX_PINNED_RECORD_PROPERTIES
          return <Fragment key={propertyId}>
          {pinnedItems.length > 0 && (index === 0 || index === pinnedItems.length) &&
            <div className="px-2 pt-2 pb-0.5 text-[11px] text-[var(--text-muted)]">{index === 0 ? 'Pinned' : 'Other properties'}</div>}
          <div role="listitem" data-record-property-layout={propertyId}
            data-drop-side={drop?.propertyId === propertyId ? drop.side : undefined}
            className="flex min-w-0 items-center gap-1.5 rounded-md px-0.5 py-1 data-[drop-side=before]:shadow-[inset_0_2px_var(--accent-blue)] data-[drop-side=after]:shadow-[inset_0_-2px_var(--accent-blue)]"
            onDragOver={event => {
              const source = dragged.current
              if (inFlight.current || !source || source.propertyId === propertyId || source.pinned !== pinned || !event.dataTransfer.types.includes(PROPERTY_MIME)) return
              event.preventDefault()
              event.stopPropagation()
              event.dataTransfer.dropEffect = 'move'
              const side = sideAt(event)
              setDrop(current => current?.propertyId === propertyId && current.side === side ? current : { propertyId, side })
            }}
            onDragLeave={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined)
            }}
            onDrop={event => {
              const source = dragged.current
              if (!source || source.propertyId === propertyId || source.pinned !== pinned || !event.dataTransfer.types.includes(PROPERTY_MIME)) return
              event.preventDefault()
              event.stopPropagation()
              endDrag()
              void change({ kind: 'move', propertyId: source.propertyId, targetId: propertyId, side: sideAt(event) })
            }}>
            <button type="button" draggable={!busy} data-record-property-move aria-label={'Move ' + property.name}
              title="Drag to reorder · ↑ / ↓" aria-disabled={busy}
              className="grid size-7 shrink-0 cursor-grab place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]"
              onDragStart={event => {
                if (inFlight.current) { event.preventDefault(); return }
                event.stopPropagation()
                dragged.current = { propertyId, pinned }
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData(PROPERTY_MIME, propertyId)
              }}
              onDragEnd={endDrag}
              onKeyDown={event => {
                if (!['ArrowUp', 'ArrowDown'].includes(event.key) || event.nativeEvent.isComposing) return
                event.preventDefault()
                event.stopPropagation()
                if (inFlight.current) return
                const upward = event.key === 'ArrowUp'
                const target = ordered[index + (upward ? -1 : 1)]
                if (!target || target.pinned !== pinned) return
                restoreControl.current = { propertyId, control: 'move' }
                void change({ kind: 'move', propertyId, targetId: target.propertyId, side: upward ? 'before' : 'after' })
              }}>
              <GripVertical size={14} aria-hidden />
            </button>
            <span title={property.name} className="min-w-0 flex-1 truncate">{property.name}</span>
            <button type="button" data-record-property-pin aria-label={(pinned ? 'Unpin ' : 'Pin ') + property.name}
              aria-pressed={Boolean(pinned)} aria-disabled={busy} disabled={pinLimitReached}
              title={pinLimitReached ? `Maximum ${MAX_PINNED_RECORD_PROPERTIES} pinned properties` : pinned ? 'Unpin property' : 'Pin under title'}
              className="grid size-7 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] aria-pressed:text-[var(--accent-blue)] disabled:opacity-35 focus-visible:outline-[var(--accent-blue)]"
              onClick={() => {
                if (inFlight.current) return
                restoreControl.current = { propertyId, control: 'pin' }
                void change({ kind: 'pin', propertyId, pinned: !pinned })
              }}><Pin size={14} aria-hidden className={pinned ? 'fill-current' : undefined} /></button>
            <select aria-label={'Visibility of ' + property.name} aria-disabled={busy} disabled={Boolean(pinned)} value={visibility}
              title={pinned ? 'Visibility after unpinning' : undefined}
              onChange={event => void change({ kind: 'visibility', propertyId, visibility: event.currentTarget.value as RecordPropertyVisibility })}
              className="h-7 max-w-[48%] min-w-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 text-[12px] focus-visible:outline-[var(--accent-blue)] disabled:opacity-45">
              <option value="always">Always show</option>
              <option value="when_filled">Hide when empty</option>
              <option value="hidden">Always hide</option>
            </select>
          </div>
          </Fragment>
        })}
      </div>
      {error && <p role="alert" className="px-2 py-1 text-[12px] text-[var(--accent-red)]">{error}</p>}
    </PropertyPopover>}
  </div>
}
