import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, FileText, MoreHorizontal, Pencil, Pin, Plus, Repeat2, Settings2, Trash2 } from 'lucide-react'
import { richTextToPlainText, type BlockRecord, type DatabaseTemplateRepeat, type PropertySchema } from '@topia/core/shared'
import { useViewPopover } from './use-view-popover.js'
import { DatabaseTemplateRepeatForm } from './DatabaseTemplateRepeatForm.js'

interface Props {
  anchor: HTMLButtonElement
  templates: BlockRecord[]
  canCreateRecord: boolean
  databaseDefault?: unknown
  viewDefault?: string | null
  onSetDefault: (scope: 'database' | 'view', id?: string | null) => Promise<void>
  onBlank: () => Promise<void>
  onClose: (restoreFocus: boolean) => void
  onCreate: () => Promise<void>
  onUse: (id: string) => Promise<void>
  onEdit: (id: string) => void
  onDuplicate: (id: string) => Promise<string>
  onDelete: (id: string) => Promise<void>
  dateProperties: PropertySchema[]
  onSetRepeat: (id: string, repeat: DatabaseTemplateRepeat | null) => Promise<void>
}

export function DatabaseTemplateMenu({ anchor, templates, canCreateRecord, databaseDefault, viewDefault,
  onSetDefault, onBlank, onClose, onCreate, onUse, onEdit, onDuplicate, onDelete, dateProperties, onSetRepeat }: Props) {
  const [screen, setScreen] = useState<{ kind: 'settings' } | { kind: 'template' | 'repeat'; id: string }>()
  const focusOnReturn = useRef<string | undefined>(undefined)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const settings = screen?.kind === 'settings'
  const choices = templates.map(template => ({
    id: template.id, title: richTextToPlainText(template.properties.title) || 'Untitled template', repeat: template.format.database_template_repeat
  }))
  const managed = screen && 'id' in screen ? choices.find(choice => choice.id === screen.id) : undefined

  function openTemplate(id: string, kind: 'template' | 'repeat' = 'template') {
    setScreen({ kind, id })
    setError('')
  }

  function back(id?: string) {
    focusOnReturn.current = id
    setScreen(undefined)
    setError('')
  }

  const panel = useViewPopover(anchor, escape => {
    if (pending) return
    if (escape && screen?.kind === 'repeat' && managed) openTemplate(managed.id)
    else if (escape && screen) back(managed?.id)
    else onClose(escape)
  })
  useLayoutEffect(() => {
    if (pending) return
    const id = focusOnReturn.current
    const restored = id && panel.current?.querySelector<HTMLButtonElement>(`button[data-manage-template="${CSS.escape(id)}"]`)
    const fallback = panel.current?.querySelector<HTMLButtonElement>('button:enabled')
    const focus = restored || (panel.current?.contains(document.activeElement) ? undefined : fallback)
    focus?.focus({ preventScroll: true })
    if (restored) restored.scrollIntoView({ block: 'nearest' })
    focusOnReturn.current = undefined
  }, [panel, screen, pending])

  async function perform(action: () => Promise<void>, close = true) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await action()
      if (close) onClose(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setPending(false)
    }
  }

  const valid = (id: unknown) => templates.find(template => template.id === id)?.id
  const effective = viewDefault === null ? undefined : valid(viewDefault) ?? valid(databaseDefault)
  const templateOptions = choices.map(({ id, title }) => <option key={id} value={id}>{title}</option>)
  const fieldClass = 'mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5'
  const rowClass = 'flex min-h-8 min-w-0 items-center gap-2 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-active)] disabled:opacity-40'
  return <div ref={panel} popover="manual" role="dialog" aria-label="Database templates" data-db-popup="templates"
    className="fixed inset-auto m-0 w-64 max-h-[calc(100vh-12px)] max-w-[calc(100vw-12px)] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--text-primary)] shadow-xl"
    onKeyDown={event => {
      if (settings || screen?.kind === 'repeat' || event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
      if (!controls.length) return
      const current = controls.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 :
        (current + (event.key === 'ArrowUp' ? -1 : 1) + controls.length) % controls.length
      event.preventDefault()
      event.stopPropagation()
      controls[next].focus()
    }}>
    {settings ? <>
      <button type="button" className={rowClass + ' w-full'} disabled={pending}
        onClick={() => back()}>
        <ChevronLeft size={14} aria-hidden />Default template
      </button>
      <div className="space-y-3 px-2 py-1.5">
        <label className="block text-[var(--text-secondary)]">
          Default for this database
          <select className={fieldClass} disabled={pending} value={valid(databaseDefault) ?? '__blank'}
            onChange={event => {
              const id = event.target.value === '__blank' ? undefined : event.target.value
              void perform(() => onSetDefault('database', id), false)
            }}>
            <option value="__blank">Blank record</option>
            {templateOptions}
          </select>
        </label>
        <label className="block text-[var(--text-secondary)]">
          Default for this view
          <select className={fieldClass} disabled={pending}
            value={viewDefault === null ? '__blank' : valid(viewDefault) ?? '__inherit'}
            onChange={event => {
              const value = event.target.value
              const id = value === '__inherit' ? undefined : value === '__blank' ? null : value
              void perform(() => onSetDefault('view', id), false)
            }}>
            <option value="__inherit">Use database default</option>
            <option value="__blank">Blank record</option>
            {templateOptions}
          </select>
        </label>
      </div>
    </> : managed && screen?.kind === 'repeat' ? <>
      <button type="button" className={rowClass + ' w-full'} disabled={pending} onClick={() => openTemplate(managed.id)}>
        <ChevronLeft size={14} aria-hidden />Repeat template
      </button>
      <DatabaseTemplateRepeatForm key={managed.id} value={managed.repeat} dateProperties={dateProperties} pending={pending}
        onSave={repeat => void perform(async () => { await onSetRepeat(managed.id, repeat); openTemplate(managed.id) }, false)} />
    </> : managed ? <>
      <button type="button" title={managed.title} aria-label="Back to templates" className={rowClass + ' w-full'}
        disabled={pending} onClick={() => back(managed.id)}>
        <ChevronLeft size={14} className="shrink-0" aria-hidden />
        <span className="truncate font-medium">{managed.title}</span>
      </button>
      <div className="my-1 border-y border-[var(--border-subtle)] py-1">
        <button type="button" aria-label="Repeat template settings" data-template-repeat-state={managed.repeat ? 'on' : 'off'}
          disabled={pending} className={rowClass + ' w-full'} onClick={() => openTemplate(managed.id, 'repeat')}>
          <Repeat2 size={14} aria-hidden /><span className="flex-1">Repeat</span>
          <span className="text-xs text-[var(--text-secondary)]">{managed.repeat ? 'On' : 'Off'}</span>
          <ChevronRight size={12} aria-hidden />
        </button>
        <button type="button" disabled={pending} className={rowClass + ' w-full'}
          onClick={() => { onClose(false); onEdit(managed.id) }}>
          <Pencil size={14} aria-hidden />Edit template
        </button>
        <button type="button" disabled={pending} className={rowClass + ' w-full'}
          onClick={() => void perform(async () => back(await onDuplicate(managed.id)), false)}>
          <Copy size={14} aria-hidden />Duplicate template
        </button>
        <button type="button" disabled={pending || viewDefault === managed.id} className={rowClass + ' w-full'}
          onClick={() => void perform(async () => { await onSetDefault('view', managed.id); back(managed.id) }, false)}>
          {viewDefault === managed.id ? <Check size={14} aria-hidden /> : <Pin size={14} aria-hidden />}
          Set as default for this view
        </button>
        <button type="button" disabled={pending || databaseDefault === managed.id} className={rowClass + ' w-full'}
          onClick={() => void perform(async () => { await onSetDefault('database', managed.id); back(managed.id) }, false)}>
          {databaseDefault === managed.id ? <Check size={14} aria-hidden /> : <Pin size={14} aria-hidden />}
          Set as default for database
        </button>
      </div>
      <button type="button" disabled={pending} className={rowClass + ' w-full text-[var(--accent-red)]'}
        onClick={() => void perform(async () => {
          const index = choices.findIndex(choice => choice.id === managed.id)
          await onDelete(managed.id)
          back((choices[index + 1] ?? choices[index - 1])?.id)
        }, false)}>
        <Trash2 size={14} aria-hidden />Delete template
      </button>
    </> : <>
      {choices.length > 0 && <ul className="mb-1 max-h-64 overflow-y-auto border-b border-[var(--border-subtle)] pb-1">
        {choices.map(({ id, title }) => <li key={id} className="flex items-center">
          <button type="button" title={title} data-template-id={id} disabled={pending || !canCreateRecord}
            className={rowClass + ' flex-1'} onClick={() => void perform(() => onUse(id))}>
            <FileText size={14} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
            <span className="truncate">{title}</span>
            {effective === id && <Pin size={12} aria-label="Default for this view" className="ml-auto shrink-0 text-[var(--accent-blue)]" />}
          </button>
          <button type="button" data-manage-template={id} aria-label={'Manage ' + title} title={'Manage ' + title}
            disabled={pending} className={rowClass + ' text-[var(--text-secondary)]'}
            onClick={() => openTemplate(id)}><MoreHorizontal size={16} aria-hidden /></button>
        </li>)}
      </ul>}
      <button type="button" className={rowClass + ' w-full'} disabled={pending || !canCreateRecord}
        onClick={() => void perform(onBlank)}>
        <FileText size={14} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />Blank record
      </button>
      <button type="button" className={rowClass + ' w-full'} disabled={pending} onClick={() => void perform(onCreate)}>
        <Plus size={14} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />New template
      </button>
      <button type="button" className={rowClass + ' w-full'} disabled={pending}
        onClick={() => { setScreen({ kind: 'settings' }); setError('') }}>
        <Settings2 size={14} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />Default template
      </button>
    </>}
    {error && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{error}</p>}
  </div>
}
