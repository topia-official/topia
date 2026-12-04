import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Trash2 } from 'lucide-react'
import type { DatabaseOptionEdit, SelectOption } from '@topia/core/shared'
import { PropertyPopover } from './PropertyPicker.js'
import { getOptionColorClass, optionColors } from './option-colors.js'

interface Props {
  option: SelectOption
  previousId?: string
  nextId?: string
  onCommit: (edit: DatabaseOptionEdit) => Promise<void>
  onClose: (restoreFocus: boolean) => void
}

const itemClass = 'flex h-7 items-center gap-2 rounded px-2 text-left hover:bg-[var(--bg-hover)] disabled:opacity-35'

export function OptionEditor({ option, previousId, nextId, onCommit, onClose }: Props) {
  const panelId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [label, setLabel] = useState(option.value)
  const [color, setColor] = useState(option.color)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const mounted = useRef(false)
  const original = useRef(option)
  const name = label.trim()
  const nameChanged = name !== original.current.value
  const colorChanged = color !== original.current.color

  useLayoutEffect(() => {
    mounted.current = true
    input.current?.select()
    return () => { mounted.current = false }
  }, [])

  async function submit(edit: DatabaseOptionEdit) {
    if (writing.current) return
    writing.current = true
    setPending(true)
    setError('')
    try {
      await onCommit(edit)
      if (mounted.current) {
        if (edit.action === 'move' && (nameChanged || colorChanged)) {
          requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
        } else onClose(true)
      }
    } catch (cause) {
      if (mounted.current) {
        const message = cause instanceof Error ? cause.message : String(cause)
        setError(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''))
      }
    } finally {
      writing.current = false
      if (mounted.current) setPending(false)
    }
  }

  return <PropertyPopover kind="optionEditor" id={panelId} label={'Edit option ' + option.value} onClose={onClose}>
    <form aria-busy={pending} onSubmit={event => {
      event.preventDefault()
      if (confirmDelete || !name || !(nameChanged || colorChanged)) return
      void submit({ action: 'update', ...(nameChanged && {value: name}), ...(colorChanged && {color}) })
    }}>
      <fieldset disabled={pending} className="min-w-0">
        <label className="block px-1 py-1">
          <span className="sr-only">Option name</span>
          <input ref={input} aria-label="Option name" value={label} onChange={e => setLabel(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                if (e.nativeEvent.isComposing || e.keyCode === 229) e.preventDefault()
                else if (name && !nameChanged && !colorChanged && !confirmDelete) {
                  e.preventDefault()
                  onClose(true)
                }
              }
              e.stopPropagation()
            }}
            className="selectable-text w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 outline-none focus:border-[var(--accent-blue)]" />
        </label>
        <div role="group" aria-label="Color" className="flex flex-wrap gap-1 px-1 py-1">
          {optionColors.map(candidate => <button key={candidate} type="button" aria-pressed={color === candidate}
            aria-label={'Color ' + candidate} title={candidate} onClick={() => setColor(candidate)}
            className={'flex size-5 items-center justify-center rounded aria-pressed:ring-1 aria-pressed:ring-[var(--border-strong)] ' + getOptionColorClass(candidate)}>
            {color === candidate && <Check size={12} aria-hidden />}
          </button>)}
        </div>
        <div className="flex items-center justify-between gap-2 px-1 py-1.5">
          <span className={'max-w-32 truncate rounded px-1.5 text-xs ' + getOptionColorClass(color)}>{name || option.value}</span>
          <button type="submit" disabled={confirmDelete || !name || !(nameChanged || colorChanged)}
            className="shrink-0 rounded bg-[var(--accent-blue)] px-2 py-1 text-xs text-white disabled:opacity-40">Save changes</button>
        </div>
        <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
          {confirmDelete ? <div className="space-y-1.5 p-1">
            <p className="text-xs text-[var(--text-secondary)]">Remove this option from the property and its records?</p>
            <div className="flex justify-end gap-1">
              <button type="button" className={itemClass} onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button type="button" className={itemClass + ' text-[var(--accent-red)]'}
                onClick={() => void submit({action: 'delete'})}>Confirm delete</button>
            </div>
          </div> : <>
            <div className="flex items-center">
              <button type="button" className={itemClass} disabled={!previousId}
                onClick={() => previousId && void submit({action: 'move', targetId: previousId, side: 'before'})}>
                <ArrowUp size={13} aria-hidden />Move up</button>
              <button type="button" className={itemClass} disabled={!nextId}
                onClick={() => nextId && void submit({action: 'move', targetId: nextId, side: 'after'})}>
                <ArrowDown size={13} aria-hidden />Move down</button>
            </div>
            <button type="button" className={itemClass + ' w-full text-[var(--text-secondary)] hover:text-[var(--accent-red)]'}
              onClick={() => setConfirmDelete(true)}><Trash2 size={13} aria-hidden />Delete option</button>
          </>}
        </div>
        {error && <p role="alert" className="px-1 py-1 text-[var(--accent-red)]">{error}</p>}
      </fieldset>
    </form>
  </PropertyPopover>
}
