import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, Eraser, PaintBucket, Type } from 'lucide-react'
import { SIMPLE_TABLE_COLORS, type SimpleTableCellColors, type SimpleTableCellEdit, type SimpleTableColor } from '@topia/core/shared'
import { moveMenuFocus, useMenuDismiss, useMenuPosition } from '../menus/menu-hooks.js'

type Channel = keyof SimpleTableCellColors

interface CellMenuProps {
  rect: DOMRect
  mergeLabel: string | null
  colors: Partial<Record<Channel, SimpleTableColor | null>>
  onClose: (restore: boolean) => void
  onMerge: () => void
  onEdit: (edit: SimpleTableCellEdit) => void
  onTrack: (axis: 'row' | 'column', trigger: HTMLButtonElement) => void
}

const item = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] leading-5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] focus-visible:outline-none'
const colorTitle = { text: 'Text color', background: 'Background color' }

export function SimpleTableCellMenu({ rect, mergeLabel, colors, onClose, onMerge, onEdit, onTrack }: CellMenuProps) {
  const [channel, setChannel] = useState<Channel>()
  const previous = useRef<Channel | undefined>(undefined)
  const panel = useMenuPosition<HTMLDivElement>(() => rect, 'below', 340)
  useMenuDismiss(panel, reason => {
    if (reason === 'escape' && channel) setChannel(undefined)
    else onClose(reason === 'escape')
  })
  useLayoutEffect(() => {
    const root = panel.current
    const target = channel ? root?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? root?.querySelector<HTMLButtonElement>('[data-color-default]')
      : previous.current ? root?.querySelector<HTMLButtonElement>(`[data-color-channel="${previous.current}"]`)
        : root?.querySelector<HTMLButtonElement>('button')
    target?.focus({ preventScroll: true })
    if (channel) target?.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions)
    previous.current = channel
  }, [channel, panel])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft' && channel) {
      event.preventDefault()
      event.stopPropagation()
      setChannel(undefined)
      return
    }
    const target = event.target as HTMLButtonElement
    if (event.key === 'ArrowRight' && !channel && target.dataset.colorChannel) {
      event.preventDefault()
      event.stopPropagation()
      setChannel(target.dataset.colorChannel as Channel)
      return
    }
    moveMenuFocus(event)
  }

  return <div ref={panel} data-editor-menu="" role="menu" aria-label={channel ? colorTitle[channel] : 'Table cell options'}
    onKeyDown={navigate} className="topia-scroller fixed z-50 w-44 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-lg">
    {channel ? <>
      <button type="button" role="menuitem" className={item} onClick={() => setChannel(undefined)}>
        <ChevronLeft size={14} aria-hidden /> {colorTitle[channel]}
      </button>
      {([null, ...SIMPLE_TABLE_COLORS] as const).map(color => {
        const label = color ? color[0].toUpperCase() + color.slice(1) : 'Default'
        const sample = color ? 'ln-color-' + color + (channel === 'background' ? '_background' : '') : ''
        return <button key={color ?? 'default'} type="button" role="menuitemradio" aria-label={label}
          data-color-default={color === null ? '' : undefined} aria-checked={colors[channel] === color}
          onClick={() => onEdit({ type: 'colorCells', channel, color })} className={item}>
          <span aria-hidden="true" className={'grid size-5 place-items-center rounded border border-[var(--border-subtle)] font-medium ' + sample}>A</span>
          {label}
          {colors[channel] === color && <Check size={13} aria-hidden className="ml-auto" />}
        </button>
      })}
    </> : <>
      {mergeLabel && <button type="button" role="menuitem" className={item} onClick={onMerge}>{mergeLabel}</button>}
      {(['text', 'background'] as const).map(value => {
        const Icon = value === 'text' ? Type : PaintBucket
        return <button key={value} type="button" role="menuitem" aria-haspopup="menu" data-color-channel={value}
          onClick={() => setChannel(value)} className={item}>
          <Icon size={14} aria-hidden /> {colorTitle[value]} <ChevronRight size={13} aria-hidden className="ml-auto" />
        </button>
      })}
      <button type="button" role="menuitem" className={item} onClick={() => onEdit({ type: 'clearCells' })}>
        <Eraser size={14} aria-hidden /> Clear contents
      </button>
      <div className="my-1 border-t border-[var(--border-subtle)]" />
      <button type="button" role="menuitem" aria-haspopup="menu" className={item} onClick={event => onTrack('row', event.currentTarget)}>Row options</button>
      <button type="button" role="menuitem" aria-haspopup="menu" className={item} onClick={event => onTrack('column', event.currentTarget)}>Column options</button>
    </>}
  </div>
}
