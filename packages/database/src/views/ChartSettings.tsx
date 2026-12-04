import { useLayoutEffect, useRef, useState } from 'react'
import { CHART_DATE_UNITS, CHART_KINDS, CHART_METRICS, CHART_SORTS, canUseChartDateUnit, type ChartLayoutEdit } from '@topia/core/shared'
import { useViewPopover } from '../components/use-view-popover.js'
import { chartConfiguration, type ChartPoint } from './chart-data.js'

export const chartTypes = { bar: 'Vertical bars', horizontal_bar: 'Horizontal bars', line: 'Line', donut: 'Donut', number: 'Number' }
export const chartMetrics = { count: 'Record count', sum: 'Sum', average: 'Average', min: 'Minimum', max: 'Maximum' }
const dateUnits = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' }
const orders = { category: 'Category order', category_desc: 'Reverse category order', value_asc: 'Value ascending', value_desc: 'Value descending' }
const field = 'w-full min-w-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[var(--text-primary)]'
const label = 'block min-w-0 space-y-1 text-xs text-[var(--text-secondary)]'

export function ChartSettings({ anchor, settings, categories, dateGroups, onChange, onClose }: {
  anchor: HTMLButtonElement
  settings: ReturnType<typeof chartConfiguration>
  categories: ChartPoint[]
  dateGroups: boolean
  onChange: (edit: ChartLayoutEdit) => Promise<void>
  onClose: (restoreFocus: boolean) => void
}) {
  const panel = useViewPopover(anchor, onClose)
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const bar = settings.kind === 'bar' || settings.kind === 'horizontal_bar'
  const canCompare = bar || settings.kind === 'line'
  const canStack = settings.metric === 'count' || settings.metric === 'sum'
  const hasDateField = [settings.group, canCompare ? settings.series : undefined].some(property =>
    property?.type !== 'formula' && canUseChartDateUnit(property?.type))
  useLayoutEffect(() => { panel.current?.querySelector('select')?.focus({ preventScroll: true }) }, [panel])

  async function write(edit: ChartLayoutEdit) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError('')
    try { await onChange(edit) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { inFlight.current = false; setPending(false) }
  }

  return <div ref={panel} popover="manual" role="dialog" aria-label="Chart settings" data-db-popup="chartSettings" aria-busy={pending}
    className="fixed inset-auto m-0 w-72 max-w-[calc(100vw-12px)] max-h-[calc(100vh-12px)] space-y-2 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 shadow-xl">
    <label className={label}>Chart type
      <select className={field} value={settings.kind} aria-disabled={pending} onChange={event => {
        const type = CHART_KINDS.find(item => item === event.currentTarget.value)
        if (type) void write({ kind: 'type', type })
      }}>{CHART_KINDS.map(type => <option key={type} value={type}>{chartTypes[type]}</option>)}</select>
    </label>
    <div className={'grid gap-2 ' + (settings.metric === 'count' ? 'grid-cols-1' : 'grid-cols-2')}>
      <label className={label}>Measurement
        <select className={field} value={settings.metric} aria-disabled={pending} onChange={event => {
          const metric = CHART_METRICS.find(item => item === event.currentTarget.value)
          if (metric) void write({ kind: 'metric', metric, propertyId: settings.measure?.id })
        }}>{CHART_METRICS.filter(metric => metric === 'count' || settings.metrics.length).map(metric => <option key={metric} value={metric}>{chartMetrics[metric]}</option>)}</select>
      </label>
      {settings.metric !== 'count' && <label className={label}>Value property
        <select className={field} value={settings.measure?.id ?? ''} aria-disabled={pending}
          onChange={event => void write({ kind: 'metric', metric: settings.metric, propertyId: event.currentTarget.value })}>
          {settings.metrics.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
        </select>
      </label>}
    </div>
    {settings.kind !== 'number' && <>
      <label className={label}>Category property
        <select className={field} value={settings.group?.id ?? ''} aria-disabled={pending}
          onChange={event => void write({ kind: 'group', propertyId: event.currentTarget.value || null })}>
          <option value="">All records</option>
          {settings.groups.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
        </select>
      </label>
      {canCompare && <label className={label}>Break down by
        <select className={field} value={settings.series?.id ?? ''} aria-disabled={pending}
          onChange={event => void write({ kind: 'series', propertyId: event.currentTarget.value || null })}>
          <option value="">None</option>
          {settings.groups.filter(property => property.id !== settings.group?.id).map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
        </select>
      </label>}
      {bar && settings.series && canStack && <label className={label}>Bar arrangement
        <select className={field} value={settings.barMode} aria-disabled={pending} onChange={event => {
          const mode = event.currentTarget.value
          if (mode === 'grouped' || mode === 'stacked') void write({ kind: 'bar_mode', mode })
        }}><option value="grouped">Side by side</option><option value="stacked">Stacked</option></select>
      </label>}
      {(dateGroups || hasDateField) && <label className={label}>Date interval
        <select className={field} value={settings.unit} aria-disabled={pending} onChange={event => {
          const unit = CHART_DATE_UNITS.find(item => item === event.currentTarget.value)
          if (unit) void write({ kind: 'date_unit', unit })
        }}>{CHART_DATE_UNITS.map(unit => <option key={unit} value={unit}>{dateUnits[unit]}</option>)}</select>
      </label>}
      {settings.group && <label className={label}>Sort categories
        <select className={field} value={settings.sort} aria-disabled={pending} onChange={event => {
          const sort = CHART_SORTS.find(item => item === event.currentTarget.value)
          if (sort) void write({ kind: 'sort', sort })
        }}>{CHART_SORTS.map(sort => <option key={sort} value={sort}>{orders[sort]}</option>)}</select>
      </label>}
      {settings.group && ['checkbox', 'select', 'multi_select', 'status'].includes(settings.group.type) &&
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={settings.showEmpty} aria-disabled={pending}
          onChange={event => void write({ kind: 'show_empty', show: event.currentTarget.checked })} />Include categories with no records</label>}
      {settings.group && !!categories.length && <fieldset className="border-t border-[var(--border-subtle)] pt-1.5">
        <legend className="text-xs text-[var(--text-secondary)]">Visible categories</legend>
        <div className="topia-scroller max-h-32 space-y-1 overflow-y-auto">
          {categories.map(point => <label key={point.key} className="flex items-center gap-2 text-xs" title={point.label}>
            <input type="checkbox" data-chart-category={point.key} checked={!settings.hidden.has(point.key)} aria-disabled={pending}
              onChange={event => void write({ kind: 'category_visibility', key: point.key, visible: event.currentTarget.checked })} />
            <span className="min-w-0 truncate">{point.label}</span>
          </label>)}
        </div>
      </fieldset>}
    </>}
    {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}
