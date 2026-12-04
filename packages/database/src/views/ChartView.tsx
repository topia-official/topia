import { PageIcon } from '@topia/core/page-icon'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, SlidersHorizontal } from 'lucide-react'
import { requestsNewTab, richTextToPlainText, type BlockRecord, type ChartLayoutEdit, type CollectionRecord,
  type CollectionViewRecord } from '@topia/core/shared'
import { useViewPopover } from '../components/use-view-popover.js'
import { buildChartData, chartConfiguration, type ChartPoint } from './chart-data.js'
import { ChartSettings, chartMetrics } from './ChartSettings.js'
import { AxisChart, chartValue, DonutChart } from './ChartPlot.js'

interface ChartViewProps {
  collection: CollectionRecord
  view: CollectionViewRecord
  rows: BlockRecord[]
  relatedRows?: Record<string, BlockRecord>
  relatedCollections?: Record<string, CollectionRecord>
  onChange: (edit: ChartLayoutEdit) => Promise<void>
  onOpenRow: (id: string, newTab?: boolean) => void
}

function ChartRecords({ point, anchor, numeric, onClose, onOpen }: {
  point: ChartPoint
  anchor: HTMLElement | SVGElement
  numeric: boolean
  onClose: (restore: boolean) => void
  onOpen: (id: string, newTab?: boolean) => void
}) {
  const panel = useViewPopover(anchor, onClose)
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase()
  const entries = point.entries.filter(({ row }) => !needle || richTextToPlainText(row.properties.title).toLocaleLowerCase().includes(needle))
  useLayoutEffect(() => {
    const focus = panel.current?.querySelector<HTMLElement>('input, button') ?? panel.current
    focus?.focus({ preventScroll: true })
  }, [panel])

  return <div ref={panel} tabIndex={-1} popover="manual" role="dialog" aria-label={'Records in ' + point.label} data-db-popup="chartRecords"
    className="fixed inset-auto m-0 w-72 max-w-[calc(100vw-12px)] max-h-[calc(100vh-12px)] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl">
    <div className="flex items-start justify-between gap-2 px-1 py-1 text-sm">
      <span className="min-w-0 break-words font-medium">{point.label}</span>
      <span className="tabular-nums text-[var(--text-secondary)]">{chartValue(point.value)}</span>
    </div>
    {point.entries.length > 7 && <input aria-label="Search records" value={query} onChange={event => setQuery(event.currentTarget.value)}
      placeholder="Search records…" className="selectable-text mb-1 w-full rounded border border-[var(--border-subtle)] px-2 py-1 text-xs" />}
    <div className="topia-scroller max-h-64 overflow-y-auto">
      {entries.map(({ row, measure }) => <button key={row.id} type="button" data-chart-row={row.id}
        className="flex w-full items-center gap-2 rounded px-1.5 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
        onClick={event => { onClose(false); onOpen(row.id, requestsNewTab(event)) }}>
        <span className="shrink-0" aria-hidden>{<PageIcon value={row.format.page_icon} fallback={<FileText size={14} />} />}</span>
        <span className="min-w-0 flex-1 truncate">{richTextToPlainText(row.properties.title) || 'Untitled'}</span>
        {numeric && <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">{chartValue(measure)}</span>}
      </button>)}
      {!entries.length && <p className="px-1.5 py-2 text-xs text-[var(--text-muted)]">{needle ? 'No matching records' : 'No records in this category'}</p>}
    </div>
  </div>
}

export function ChartView({ collection, view, rows, relatedRows, relatedCollections, onChange, onOpenRow }: ChartViewProps) {
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLButtonElement>()
  const [drilldown, setDrilldown] = useState<{ key: string; anchor: HTMLElement | SVGElement }>()
  const [legendError, setLegendError] = useState('')
  const editingLegend = useRef(false)
  const settings = useMemo(() => chartConfiguration(collection.schema, view.format), [collection.schema, view.format])
  const data = useMemo(() => buildChartData(rows, collection.schema, settings, relatedRows, relatedCollections),
    [rows, collection.schema, settings, relatedRows, relatedCollections])
  const metricLabel = chartMetrics[settings.metric]
  const description = settings.metric !== 'count' && settings.measure ? metricLabel + ' of ' + settings.measure.name : metricLabel
  const overall: ChartPoint = { key: 'overall', label: 'All records', value: data.aggregate, color: '', entries: data.entries }
  const stack = settings.barMode === 'stacked' && (settings.kind === 'bar' || settings.kind === 'horizontal_bar') &&
    (settings.metric === 'count' || settings.metric === 'sum')
  const name = [description, settings.kind === 'number' ? undefined : settings.group?.name, data.activeSeries ? settings.series?.name : undefined]
    .filter(Boolean).join(' · ')

  const selected = drilldown && (settings.kind === 'number' && drilldown.key === overall.key ? overall :
    (data.activeSeries ? data.seriesPoints : data.points).find(point => point.key === drilldown.key))
  function select(point: ChartPoint, anchor: HTMLElement | SVGElement) {
    setDrilldown(current => current?.anchor === anchor ? undefined : { key: point.key, anchor })
  }

  async function toggleSeries(key: string) {
    if (editingLegend.current) return
    editingLegend.current = true
    setLegendError('')
    try { await onChange({ kind: 'series_visibility', key, visible: settings.hiddenSeries.has(key) }) }
    catch (reason) { setLegendError(reason instanceof Error ? reason.message : String(reason)) }
    finally { editingLegend.current = false }
  }

  return <div data-chart-view={settings.kind} className="border-t border-[var(--border-subtle)] px-3 pt-2 pb-3">
    <div className="mb-1 flex items-center justify-between gap-2">
      <p className="min-w-0 truncate text-xs text-[var(--text-secondary)]">
        {name}
      </p>
      <button type="button" aria-label="Chart settings" title="Chart settings" aria-haspopup="dialog" aria-expanded={Boolean(settingsAnchor)}
        className="grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]"
        onClick={event => setSettingsAnchor(settingsAnchor ? undefined : event.currentTarget)}><SlidersHorizontal size={15} aria-hidden /></button>
    </div>
    {settingsAnchor && <ChartSettings anchor={settingsAnchor} settings={settings} categories={data.categories} dateGroups={data.dateGroups}
      onChange={onChange} onClose={restore => {
        setSettingsAnchor(undefined)
        if (restore) settingsAnchor.focus({ preventScroll: true })
      }} />}
    {settings.kind === 'number' ? <button type="button" data-chart-bucket="overall" aria-haspopup="dialog" aria-label={description + ', ' + chartValue(data.aggregate)}
      className="my-3 flex w-full items-center justify-center rounded-md py-5 text-5xl font-semibold tracking-tight tabular-nums hover:bg-[var(--bg-hover)]"
      onClick={event => select(overall, event.currentTarget)}>{chartValue(data.aggregate)}</button> :
      !data.points.length ? <p role="status" className="py-12 text-center text-sm text-[var(--text-muted)]">
        {data.categories.length ? 'All categories are hidden' : 'No records to chart'}
      </p> : data.activeSeries && !data.seriesPoints.length ? <p role="status" className="py-12 text-center text-sm text-[var(--text-muted)]">
        {data.visibleSeries.length ? 'No records in the visible series and categories' : 'All series are hidden'}
      </p> : settings.kind === 'donut' ?
        <DonutChart points={data.points} measure={data.visibleAggregate} measureLabel={metricLabel} select={select} /> :
        <AxisChart points={data.points} kind={settings.kind} select={select} series={data.visibleSeries} splits={data.seriesPoints} stack={stack} />}
    {!!data.series.length && <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Chart series">
      {data.series.map(item => {
        const visible = !settings.hiddenSeries.has(item.key)
        return <button key={item.key} type="button" data-chart-series-toggle={item.key} aria-pressed={visible}
          title={(visible ? 'Hide ' : 'Show ') + item.label} className="inline-flex max-w-full items-center gap-1.5 rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)] aria-[pressed=false]:opacity-55"
          onClick={() => void toggleSeries(item.key)}>
          <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: item.color }} />
          <span className="truncate">{item.label}</span>
        </button>
      })}
    </div>}
    {stack && data.overlappingSeries && <p className="px-2 pt-1 text-xs text-[var(--text-secondary)]">Records in multiple series contribute to each of those series.</p>}
    {legendError && <p role="alert" className="px-2 py-1 text-xs text-[var(--accent-red)]">{legendError}</p>}
    {selected && drilldown?.anchor.isConnected && <ChartRecords key={selected.key} point={selected} anchor={drilldown.anchor}
      numeric={settings.metric !== 'count'} onOpen={onOpenRow} onClose={restore => {
        setDrilldown(undefined)
        if (restore) drilldown.anchor.focus({ preventScroll: true })
      }} />}
  </div>
}
