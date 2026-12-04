import { useState } from 'react'
import { addDays, localToday, type DatabaseTemplateRepeat, type PropertySchema } from '@topia/core/shared'

const field = 'w-full min-w-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[var(--text-primary)]'
const frequencies = [
  ['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']
] as const

export function DatabaseTemplateRepeatForm({ value, dateProperties, pending, onSave }: {
  value?: DatabaseTemplateRepeat
  dateProperties: PropertySchema[]
  pending: boolean
  onSave: (repeat: DatabaseTemplateRepeat | null) => void
}) {
  const [draft, setDraft] = useState<DatabaseTemplateRepeat>(() => value ?? ({
    frequency: 'day', interval: 1, startDay: addDays(localToday(), 1), time: '09:00',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
  }))
  const dateProperty = dateProperties.some(property => property.id === draft.dateProperty) ? draft.dateProperty : undefined

  return <form className="space-y-2 px-2 pb-2 pt-1 text-[var(--text-secondary)]" onSubmit={event => {
    event.preventDefault()
    if (!pending) onSave({ ...draft, dateProperty })
  }}>
    <fieldset disabled={pending} className="space-y-2">
      <div className="grid grid-cols-[4rem_1fr] gap-2">
        <label className="grid gap-1">Every
          <input type="number" className={field} min={1} max={365} required value={Number.isNaN(draft.interval) ? '' : draft.interval}
            onChange={event => setDraft({ ...draft, interval: event.target.valueAsNumber })} />
        </label>
        <label className="grid gap-1">Frequency
          <select className={field} value={draft.frequency}
            onChange={event => setDraft({ ...draft, frequency: event.target.value as DatabaseTemplateRepeat['frequency'] })}>
            {frequencies.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      </div>
      <label className="grid gap-1">Start date
        <input type="date" className={field} min="1900-01-01" max="9999-12-31" required value={draft.startDay}
          onChange={event => setDraft({ ...draft, startDay: event.target.value })} />
      </label>
      <label className="grid gap-1">Time
        <input type="time" className={field} required value={draft.time}
          onChange={event => setDraft({ ...draft, time: event.target.value })} />
      </label>
      {dateProperties.length > 0 && <label className="grid gap-1">Set record date
        <select className={field} value={dateProperty ?? ''} onChange={event => setDraft({ ...draft, dateProperty: event.target.value || undefined })}>
          <option value="">Use template value</option>
          {dateProperties.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
        </select>
      </label>}
      <p className="text-xs">{draft.timeZone} · Missed records are created when the app reopens.</p>
      <div className="flex items-center justify-end gap-2">
        {value && <button type="button" className="rounded px-2 py-1.5 text-[var(--accent-red)] hover:bg-[var(--bg-hover)]"
          onClick={() => onSave(null)}>Turn off repeat</button>}
        <button type="submit" className="rounded bg-[var(--accent-blue)] px-2.5 py-1.5 text-white">Save repeat</button>
      </div>
    </fieldset>
  </form>
}
