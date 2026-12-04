import { useRef, useState, type DragEvent } from 'react'
import { Eye, EyeOff, GripVertical } from 'lucide-react'
import type { CollectionRecord, ViewPropertyEdit, ViewPropertyLayout, ViewType } from '@topia/core/shared'
import { propertyIcon } from '../views/property-icons.js'

const DRAG_TYPE = 'application/x-topia-view-property'
type Placement = { id: string; side: 'before' | 'after' }

export interface ViewPropertySettingsProps {
  type: ViewType
  schema: CollectionRecord['schema']
  layout: ViewPropertyLayout[]
  onChange: (edit: ViewPropertyEdit) => Promise<void>
}

export function ViewPropertySettings({ type, schema, layout, onChange }: ViewPropertySettingsProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [drop, setDrop] = useState<Placement>()
  const writing = useRef(false)
  const source = useRef<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const canMove = (id: string) => type === 'table' || schema[id].type !== 'title'

  function finishDrag() {
    source.current = null
    setDrop(undefined)
  }

  async function change(edit: ViewPropertyEdit, refocus = false) {
    if (writing.current) return
    writing.current = true
    setBusy(true)
    setError('')
    try {
      await onChange(edit)
      if (refocus) {
        requestAnimationFrame(() => {
          const handle = list.current?.querySelector<HTMLButtonElement>(
            `[data-view-property="${CSS.escape(edit.propertyId)}"] [data-property-move]`
          )
          if (handle && (document.activeElement === document.body || document.activeElement === handle)) handle.focus()
        })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  function placement(event: DragEvent<HTMLDivElement>, id: string): Placement | undefined {
    if (!source.current || source.current === id || !canMove(id) || !event.dataTransfer.types.includes(DRAG_TYPE)) return
    const bounds = event.currentTarget.getBoundingClientRect()
    return { id, side: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after' }
  }

  return <div ref={list} data-view-property-settings="" aria-busy={busy}
    className="max-h-[min(50dvh,360px)] space-y-0.5 overflow-y-auto overscroll-contain p-1">
    {layout.map(({ property: id, visible }, index) => {
      const property = schema[id]
      const Icon = propertyIcon(property)
      const Visibility = visible ? Eye : EyeOff
      return <div key={id} data-view-property={id} data-property-drop={drop?.id === id ? drop.side : undefined}
        className="relative flex min-w-0 items-center gap-1.5 rounded px-0.5 py-0.5 hover:bg-[var(--bg-hover)] data-[property-drop=before]:shadow-[inset_0_2px_var(--accent-blue)] data-[property-drop=after]:shadow-[inset_0_-2px_var(--accent-blue)]"
        onDragOver={event => {
          const target = placement(event, id)
          if (!target) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDrop(previous => previous?.id === id && previous.side === target.side ? previous : target)
        }}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            setDrop(previous => previous?.id === id ? undefined : previous)
          }
        }}
        onDrop={event => {
          const target = placement(event, id)
          const propertyId = source.current
          if (!target || !propertyId) return
          event.preventDefault()
          event.stopPropagation()
          finishDrag()
          void change({ kind: 'move', propertyId, targetId: id, side: target.side })
        }}>
        {canMove(id) ? <button type="button" data-property-move="" draggable aria-label={`Move ${property.name}`}
          title="Drag to reorder or use the arrow keys" aria-disabled={busy}
          className="grid size-6 shrink-0 cursor-grab place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)] active:cursor-grabbing"
          onDragStart={event => {
            if (writing.current) { event.preventDefault(); return }
            event.stopPropagation()
            source.current = id
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData(DRAG_TYPE, id)
          }}
          onDragEnd={finishDrag}
          onKeyDown={event => {
            if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return
            const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
            if (!step) return
            event.preventDefault()
            event.stopPropagation()
            const targetId = layout[index + step]?.property
            if (targetId && canMove(targetId)) void change({ kind: 'move', propertyId: id, targetId }, true)
          }}><GripVertical size={14} aria-hidden /></button> : <span className="size-6 shrink-0" aria-hidden />}
        {Icon && <Icon size={14} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />}
        <span className="min-w-0 flex-1 truncate" title={property.name}>{property.name}</span>
        {property.type !== 'title' || type === 'gallery'
          ? <button type="button" aria-label={`Show ${property.name}`} aria-pressed={visible} aria-disabled={busy}
              title={visible ? 'Hide property' : 'Show property'}
              onClick={() => void change({ kind: 'visibility', propertyId: id, visible: !visible })}
              className="grid size-6 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-active)] aria-pressed:text-[var(--text-primary)]">
              <Visibility size={15} aria-hidden />
            </button>
          : <span title="Always shown" className="grid size-6 shrink-0 place-items-center text-[var(--text-muted)]"><Eye size={14} aria-hidden /></span>}
      </div>
    })}
    {error && <p role="alert" className="px-1.5 py-1 text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}
