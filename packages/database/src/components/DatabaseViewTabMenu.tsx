import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, GitBranch, LayoutGrid, Link2, ListTree, Palette, PanelRightOpen, Pencil, Pin, PinOff, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useViewPopover } from './use-view-popover.js'
import { ViewPropertySettings, type ViewPropertySettingsProps } from './ViewPropertySettings.js'
import { GalleryLayoutSettings } from './GalleryLayoutSettings.js'
import { CalendarLayoutSettings } from './CalendarLayoutSettings.js'
import { ConditionalColorSettings, type ConditionalColorSettingsProps } from './ConditionalColorSettings.js'
import { SubItemSettings, type SubItemSettingsProps } from './SubItemControls.js'
import { getDatabasePeekMode, type CollectionViewRecord, type DatabasePeekMode, type GalleryLayoutEdit, type CalendarLayoutEdit,
  type DependencyScheduling, type PropertySchema, type ViewType } from '@topia/core/shared'
import { VIEW_TYPES } from '../database-view-types.js'

interface Props {
  view: CollectionViewRecord
  anchor: HTMLButtonElement
  canDelete: boolean
  canMoveLeft: boolean
  canMoveRight: boolean
  onMove: (direction: -1 | 1) => Promise<void>
  onClose: (restoreFocus: boolean) => void
  onPeekMode: (mode: DatabasePeekMode) => Promise<void>
  onRename: (name: string) => Promise<void>
  onChangeLayout: (type: ViewType) => Promise<void>
  onDuplicate: () => Promise<void>
  onCopyLink?: () => Promise<void>
  sidebarPin?: { pinned: boolean; onChange: (pinned: boolean) => Promise<void> }
  propertySettings?: Omit<ViewPropertySettingsProps, 'type'>
  colorSettings?: Omit<ConditionalColorSettingsProps, 'onClose'>
  subItemSettings?: Omit<SubItemSettingsProps, 'view'>
  dependencies?: {
    enabled: boolean
    onToggle: (enabled: boolean) => Promise<void>
    dates: readonly PropertySchema[]
    settings: DependencyScheduling
    onSchedule: (settings: DependencyScheduling) => Promise<void>
  }
  onGalleryLayout?: (edit: GalleryLayoutEdit) => Promise<void>
  onCalendarLayout?: (edit: CalendarLayoutEdit) => Promise<void>
  onDelete: () => Promise<void>
}

export function DatabaseViewTabMenu({
  view, anchor, canDelete, canMoveLeft, canMoveRight, onMove, onClose, onPeekMode, onRename, onChangeLayout, onDuplicate,
  onCopyLink, sidebarPin, propertySettings, colorSettings, subItemSettings, dependencies, onGalleryLayout, onCalendarLayout, onDelete
}: Props) {
  const [mode, setMode] = useState<'actions' | 'rename' | 'delete' | 'peek' | 'properties' | 'colors' | 'layout' | 'layoutType' | 'subItems' | 'dependencyScheduling'>('actions')
  const [name, setName] = useState(view.name)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const returnTo = useRef<string | null>(null)
  function backToActions() {
    if (mode === 'properties') returnTo.current = '[data-view-properties-trigger]'
    if (mode === 'colors') returnTo.current = '[data-view-colors-trigger]'
    if (mode === 'layout') returnTo.current = '[data-view-layout-trigger]'
    if (mode === 'subItems') returnTo.current = '[data-sub-item-settings-trigger]'
    if (mode === 'dependencyScheduling') returnTo.current = '[data-dependency-scheduling-trigger]'
    setMode('actions')
  }
  function backToLayout() {
    returnTo.current = '[data-current-layout-trigger]'
    setMode('layout')
  }
  const panel = useViewPopover(anchor, escape => {
    if (escape && mode !== 'actions') {
      setError('')
      if (mode === 'layoutType') backToLayout()
      else backToActions()
    } else {
      onClose(escape)
    }
  })

  useLayoutEffect(() => {
    const target = returnTo.current ?? '[data-view-menu-initial]'
    returnTo.current = null
    const control = panel.current?.querySelector<HTMLElement>(target)
    control?.focus({ preventScroll: true })
    if (mode === 'layoutType') control?.scrollIntoView({ block: 'nearest' })
    if (control instanceof HTMLInputElement) control.select()
  }, [mode])

  async function perform(operation: () => Promise<void>, restoreFocus: boolean) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await operation()
      onClose(restoreFocus)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setPending(false)
    }
  }

  const action = 'flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40'
  const button = 'rounded px-2 py-1 hover:bg-[var(--bg-hover)] disabled:opacity-40'
  return <div ref={panel} popover="manual" role="dialog" aria-label={view.name + ' view options'}
    data-db-popup="viewTab"
    className={'topia-scroller fixed inset-auto m-0 max-h-[calc(100vh-12px)] max-w-[calc(100vw-12px)] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--text-primary)] shadow-xl ' +
      (mode === 'colors' ? 'w-[432px]' :
        mode === 'properties' || mode === 'layout' || mode === 'dependencyScheduling' ? 'w-[270px]' : 'w-56')}
    onKeyDown={event => {
      if ((mode !== 'actions' && mode !== 'peek' && mode !== 'layoutType') || event.nativeEvent.isComposing ||
          !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
      if (!buttons.length) return
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const direction = event.key === 'ArrowUp' ? -1 : 1
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
        (current + direction + buttons.length) % buttons.length
      event.preventDefault()
      event.stopPropagation()
      buttons[next].focus()
    }}>
    {mode === 'actions' && <>
      <button type="button" data-view-menu-initial className={action} disabled={pending} onClick={() => {
        setName(view.name)
        setError('')
        setMode('rename')
      }}>
        <Pencil size={14} aria-hidden />Rename view
      </button>
      <button type="button" className={action} disabled={pending} onClick={() => void perform(onDuplicate, false)}>
        <Copy size={14} aria-hidden />Duplicate view
      </button>
      <button type="button" className={action} disabled={pending} onClick={() => setMode('peek')}>
        <PanelRightOpen size={14} aria-hidden />Open pages in <ChevronRight size={14} aria-hidden className="ml-auto" />
      </button>
      {propertySettings && <button type="button" className={action} disabled={pending} data-view-properties-trigger=""
        onClick={() => setMode('properties')}>
        <SlidersHorizontal size={14} aria-hidden />Property visibility <ChevronRight size={14} aria-hidden className="ml-auto" />
      </button>}
      {colorSettings && <button type="button" className={action} disabled={pending} data-view-colors-trigger=""
        onClick={() => setMode('colors')}>
        <Palette size={14} aria-hidden />Conditional color <ChevronRight size={14} aria-hidden className="ml-auto" />
      </button>}
      {subItemSettings && <button type="button" className={action} disabled={pending} data-sub-item-settings-trigger=""
        onClick={() => setMode('subItems')}>
        <ListTree size={14} aria-hidden />Sub-items <ChevronRight size={14} aria-hidden className="ml-auto" />
      </button>}
      {dependencies && <button type="button" className={action} disabled={pending} data-task-dependencies-toggle
        onClick={() => void perform(() => dependencies.onToggle(!dependencies.enabled), true)}>
        <GitBranch size={14} aria-hidden />{dependencies.enabled ? 'Turn off dependencies' : 'Turn on dependencies'}
      </button>}
      {dependencies?.enabled && <button type="button" className={action} disabled={pending} data-dependency-scheduling-trigger
        onClick={() => setMode('dependencyScheduling')}>
        <SlidersHorizontal size={14} aria-hidden />Dependency scheduling <ChevronRight size={14} aria-hidden className="ml-auto" />
      </button>}
      <button type="button" className={action} disabled={pending}
        data-view-layout-trigger="" data-gallery-layout-trigger={onGalleryLayout ? '' : undefined}
        onClick={() => setMode('layout')}>
        <LayoutGrid size={14} aria-hidden />Layout <ChevronRight size={14} aria-hidden className="ml-auto" />
      </button>
      <button type="button" className={action} disabled={pending || !canMoveLeft} onClick={() => void perform(() => onMove(-1), false)}>
        <ChevronLeft size={14} aria-hidden />Move view left
      </button>
      <button type="button" className={action} disabled={pending || !canMoveRight} onClick={() => void perform(() => onMove(1), false)}>
        <ChevronRight size={14} aria-hidden />Move view right
      </button>
      {onCopyLink && <button type="button" className={action} disabled={pending} onClick={() => void perform(onCopyLink, true)}>
        <Link2 size={14} aria-hidden />Copy link to view
      </button>}
      {sidebarPin && <button type="button" className={action} disabled={pending}
        onClick={() => void perform(() => sidebarPin.onChange(!sidebarPin.pinned), true)}>
        {sidebarPin.pinned ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />}
        {sidebarPin.pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}
      </button>}
      <button type="button" className={action} disabled={pending || !canDelete} onClick={() => setMode('delete')}>
        <Trash2 size={14} aria-hidden />Delete view
      </button>
    </>}
    {mode === 'properties' && propertySettings && <>
      <button type="button" data-view-menu-initial aria-label="Back to view options" className={action + ' font-medium'}
        onClick={backToActions}><ChevronLeft size={14} aria-hidden />Property visibility</button>
      <ViewPropertySettings type={view.type} {...propertySettings} />
    </>}
    {mode === 'colors' && colorSettings && <>
      <button type="button" data-view-menu-initial aria-label="Back to view options" className={action + ' font-medium'}
        onClick={backToActions}><ChevronLeft size={14} aria-hidden />Conditional color</button>
      <ConditionalColorSettings {...colorSettings} onClose={() => onClose(true)} />
    </>}
    {mode === 'layout' && <>
      <button type="button" data-view-menu-initial aria-label="Back to view options" className={action + ' font-medium'}
        onClick={backToActions}><ChevronLeft size={14} aria-hidden />Layout</button>
      <button type="button" data-current-layout-trigger="" className={action} onClick={() => setMode('layoutType')}>
        <span>View type</span>
        <span className="ml-auto text-[var(--text-secondary)]">{VIEW_TYPES.find(item => item.type === view.type)?.label}</span>
        <ChevronRight size={14} aria-hidden />
      </button>
      {onGalleryLayout && <GalleryLayoutSettings format={view.format} schema={propertySettings?.schema ?? {}} onChange={onGalleryLayout} />}
      {onCalendarLayout && <CalendarLayoutSettings format={view.format} onChange={onCalendarLayout} />}
    </>}
    {mode === 'layoutType' && <>
      <button type="button" aria-label="Back to layout" className={action + ' font-medium'}
        onClick={backToLayout}><ChevronLeft size={14} aria-hidden />View type</button>
      {VIEW_TYPES.map(({ type, icon: Icon, label }) => {
        const selected = type === view.type
        return <button key={type} type="button" aria-pressed={selected} data-view-menu-initial={selected || undefined}
          data-view-layout-type={type} className={action} disabled={pending} onClick={() => {
            if (selected) backToLayout()
            else void perform(() => onChangeLayout(type), true)
          }}>
          <Icon size={14} aria-hidden />
          {label}{selected && <Check size={14} aria-hidden className="ml-auto text-[var(--accent-blue)]" />}
        </button>
      })}
    </>}
    {mode === 'subItems' && subItemSettings && <>
      <button type="button" data-view-menu-initial aria-label="Back to view options" className={action + ' font-medium'}
        onClick={backToActions}><ChevronLeft size={14} aria-hidden />Sub-items</button>
      <SubItemSettings {...subItemSettings} view={view} />
    </>}
    {mode === 'dependencyScheduling' && dependencies && <>
      <button type="button" data-view-menu-initial aria-label="Back to view options" className={action + ' font-medium'}
        onClick={backToActions}><ChevronLeft size={14} aria-hidden />Dependency scheduling</button>
      <form className="space-y-2 p-1.5" data-dependency-scheduling onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        const settings: DependencyScheduling = {
          date_property: String(values.get('date')),
          mode: values.get('rule') as DependencyScheduling['mode'],
          avoid_weekends: values.has('weekends')
        }
        void perform(() => dependencies.onSchedule(settings), true)
      }}>
        <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span>Scheduling date</span>
          <select name="date" defaultValue={dependencies.settings.date_property} required
            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5">
            {dependencies.dates.map(date => <option value={date.id} key={date.id}>{date.name}</option>)}
          </select>
        </label>
        <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span>Automatic shifting</span>
          <select name="rule" defaultValue={dependencies.settings.mode}
            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5">
            <option value="manual">Keep dates manual</option>
            <option value="overlap">Shift to prevent overlap</option>
            <option value="keep_gap">Preserve the gap between tasks</option>
          </select>
        </label>
        <label className="flex items-center gap-2 rounded px-0.5 py-1 text-xs">
          <input type="checkbox" name="weekends" defaultChecked={dependencies.settings.avoid_weekends} />
          Avoid weekend starts and ends
        </label>
        <div className="flex justify-end">
          <button type="submit" className={button} disabled={pending}>Save scheduling</button>
        </div>
      </form>
    </>}
    {mode === 'peek' && ([
      ['side', 'Side peek'], ['center', 'Center peek'], ['full', 'Full page']
    ] as const).map(([value, label]) => {
      const selected = getDatabasePeekMode(view) === value
      return <button key={value} type="button" aria-pressed={selected} data-view-menu-initial={selected || undefined}
        className={action + ' justify-between'} disabled={pending} onClick={() => void perform(() => onPeekMode(value), true)}>
        {label}{selected && <Check size={14} aria-hidden className="text-[var(--accent-blue)]" />}
      </button>
    })}
    {mode === 'rename' && <form onSubmit={event => {
      event.preventDefault()
      if (name.trim()) void perform(() => onRename(name.trim()), true)
    }} className="space-y-2 p-1">
      <input data-view-menu-initial aria-label="View name" value={name} onChange={event => setName(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault()
        }}
        className="selectable-text w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1" />
      <div className="flex justify-end gap-1">
        <button type="button" className={button} onClick={() => setMode('actions')}>Cancel</button>
        <button type="submit" className={button} disabled={!name.trim() || pending}>Save</button>
      </div>
    </form>}
    {mode === 'delete' && <div className="space-y-2 p-1">
      <p>Delete “{view.name}”?</p>
      <div className="flex justify-end gap-1">
        <button type="button" data-view-menu-initial className={button} onClick={() => setMode('actions')}>Cancel</button>
        <button type="button" className={button + ' text-[var(--accent-red)]'} disabled={!canDelete || pending}
          onClick={() => void perform(onDelete, false)}>Delete view</button>
      </div>
    </div>}
    {error && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{error}</p>}
  </div>
}
