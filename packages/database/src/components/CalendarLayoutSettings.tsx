import { useUiText } from '@topia/core/ui-language'
import { useRef, useState } from 'react'
import type { CalendarLayoutEdit, CollectionViewFormat } from '@topia/core/shared'

const selectClass = 'h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[13px] focus-visible:outline-[var(--accent-blue)]'

export function CalendarLayoutSettings({ format, onChange }: {
  format: CollectionViewFormat
  onChange: (edit: CalendarLayoutEdit) => Promise<void>
}) {
  const t = useUiText()
  const writing = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function change(edit: CalendarLayoutEdit) {
    if (writing.current) return
    writing.current = true
    setBusy(true)
    setError('')
    try { await onChange(edit) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally {
      writing.current = false
      setBusy(false)
    }
  }

  return <div data-calendar-layout="" aria-busy={busy} className="space-y-3 p-2">
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>{t('日历显示方式', 'Show calendar as', true)}</span>
      <select value={format.calendar_mode ?? 'month'} aria-label={t('日历显示方式', 'Show calendar as', true)} aria-disabled={busy} className={selectClass}
        onChange={event => {
          const mode = event.currentTarget.value
          if (mode === 'month' || mode === 'week') void change({ kind: 'mode', mode })
        }}>
        <option value="month">{t('月', 'Month', true)}</option>
        <option value="week">{t('周', 'Week', true)}</option>
      </select>
    </label>
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>{t('周起始日', 'Start week on', true)}</span>
      <select value={format.calendar_week_start ?? 'default'} aria-label={t('周起始日', 'Start week on', true)} aria-disabled={busy} className={selectClass}
        onChange={event => {
          const value = event.currentTarget.value
          void change({ kind: 'week_start', day: value === 'default' ? null : value === '1' ? 1 : 0 })
        }}>
        <option value="default">{t('工作区默认', 'Workspace default', true)}</option>
        <option value={0}>{t('星期日', 'Sunday', true)}</option>
        <option value={1}>{t('星期一', 'Monday', true)}</option>
      </select>
    </label>
    {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}
