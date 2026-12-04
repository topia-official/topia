import { useId, useRef, useState } from 'react'
import { Zap } from 'lucide-react'
import type { BlockRecord, PropertySchema } from '@topia/core/shared'
import type { PropertyRelationships } from '../types.js'
import { PropertyPopover } from './PropertyPicker.js'

export function DatabaseButtonCell({ row, property, run, inGrid }: {
  row: BlockRecord
  property: PropertySchema
  run?: PropertyRelationships['runButton']
  inGrid: boolean
}) {
  const config = property.button
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const enabled = Boolean(config && run && !row.format.page_locked)

  function close(restoreFocus: boolean) {
    setConfirming(false)
    if (restoreFocus) {
      const focusTarget = inGrid ? trigger.current?.closest<HTMLElement>('[role="gridcell"]') : trigger.current
      focusTarget?.focus({ preventScroll: true })
    }
  }

  async function activate(confirmed: boolean) {
    if (!config || !run || !enabled || pending.current) return
    if (config.confirmation && !confirmed) {
      setError('')
      setConfirming(true)
      return
    }
    pending.current = true
    setBusy(true)
    setError('')
    close(confirming)
    try {
      await run(row.id, property.id, config, confirmed)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <div className="min-w-0">
    <button ref={trigger} type="button" tabIndex={inGrid ? -1 : undefined} data-layer-trigger data-database-button
      disabled={!enabled} aria-disabled={busy || undefined} aria-busy={busy || undefined}
      aria-haspopup={config?.confirmation ? 'dialog' : undefined}
      aria-expanded={config?.confirmation ? confirming : undefined}
      aria-controls={confirming ? id : undefined}
      title={!config ? 'Configure this button in column settings' : undefined}
      onClick={event => { event.stopPropagation(); void activate(false) }}
      className="inline-flex max-w-full items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[12px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50">
      <Zap size={12} aria-hidden className="shrink-0" />
      <span className="truncate">{config?.label ?? property.name}</span>
    </button>
    {error && <div role="alert" className="mt-1 break-words text-[12px] text-[var(--accent-red)]">{error}</div>}
    {confirming && config?.confirmation && <PropertyPopover kind="buttonConfirmation" id={id} label={config.label} width={320} onClose={close}>
      <div className="space-y-3 p-2">
        <p className="whitespace-pre-wrap break-words">{config.confirmation}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => close(true)} className="rounded px-2.5 py-1 hover:bg-[var(--bg-hover)]">Cancel</button>
          <button type="button" onClick={() => { void activate(true) }}
            className="rounded bg-[var(--accent-blue)] px-2.5 py-1 font-medium text-white">Run button</button>
        </div>
      </div>
    </PropertyPopover>}
  </div>
}
