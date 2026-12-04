import {
  addDays, canGroupChartBy, canMeasureChart, CHART_DATE_UNITS, CHART_KINDS, CHART_METRICS, CHART_SORTS,
  getRowPropertyRawValue, isCalendarDay, isDatabaseDate, isFormulaPage, localToday, richTextToPlainText,
  type BlockRecord, type ChartDateUnit, type ChartMetric, type CollectionRecord, type CollectionViewFormat, type PropertySchema
} from '@topia/core/shared'

export interface ChartEntry { row: BlockRecord; measure: number | null }
export interface ChartPoint {
  key: string
  label: string
  value: number | null
  color: string
  entries: ChartEntry[]
}
export interface ChartSeries { key: string; label: string; color: string }
export interface ChartSeriesPoint extends ChartPoint { category: string; series: string }

export interface ChartMark { point: ChartPoint; index: number; slot: number; start: number; end: number | null }

const colors = ['#2c7cad', '#418468', '#a9622e', '#8564ad', '#b65378', '#9a7822', '#bd5851', '#68798b']
const choiceColors: Record<string, string> = { blue: colors[0], green: colors[1], orange: colors[2], purple: colors[3],
  pink: colors[4], yellow: colors[5], red: colors[6], gray: colors[7], brown: '#946a51' }
const titleOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const monthName = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
export const chartNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })

export function chartConfiguration(schema: CollectionRecord['schema'], format: CollectionViewFormat) {
  const groups = Object.values(schema).filter(property => canGroupChartBy(property.type))
  const metrics = Object.values(schema).filter(property => canMeasureChart(property.type))
  const group = format.chart_group_by === null ? undefined : groups.find(property => property.id === format.chart_group_by) ??
    groups.find(property => ['status', 'select', 'multi_select', 'checkbox'].includes(property.type))
  const measure = metrics.find(property => property.id === format.chart_metric_prop) ?? metrics[0]
  const series = groups.find(property => property.id === format.chart_series_by && property.id !== group?.id)
  return {
    groups, metrics, group, measure, series,
    barMode: format.chart_bar_mode === 'stacked' ? 'stacked' : 'grouped',
    kind: CHART_KINDS.find(item => item === format.chart_kind) ?? 'bar',
    metric: (measure && CHART_METRICS.find(item => item === format.chart_metric_kind)) || 'count',
    unit: CHART_DATE_UNITS.find(item => item === format.chart_date_unit) ?? 'month',
    sort: CHART_SORTS.find(item => item === format.chart_sort) ?? 'category',
    showEmpty: format.chart_show_empty === true,
    hidden: new Set(Array.isArray(format.chart_hidden_categories) ? format.chart_hidden_categories : []),
    hiddenSeries: new Set(Array.isArray(format.chart_hidden_series) ? format.chart_hidden_series : [])
  } as const
}

interface Category { key: string; label: string; order?: number | string; color?: string }

function dateCategory(day: string, unit: ChartDateUnit): Category {
  const date = new Date(day + 'T00:00:00Z')
  if (unit === 'year') return { key: 'date:' + day.slice(0, 4), label: day.slice(0, 4), order: day.slice(0, 4) }
  if (unit === 'month') return { key: 'date:' + day.slice(0, 7), label: monthName.format(date), order: day.slice(0, 7) }
  if (unit === 'week') {
    let monday = day
    try { monday = addDays(day, -((date.getUTCDay() + 6) % 7)) } catch (error) { if (!(error instanceof RangeError)) throw error }
    return { key: 'date:' + monday, label: 'Week of ' + monday, order: monday }
  }
  return { key: 'date:' + day, label: day, order: day }
}

function stableColor(key: string) {
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) >>> 0
  return colors[hash % colors.length]
}

function numberValue(raw: unknown, property: PropertySchema): number | null {
  const v = typeof raw === 'string' && property.type === 'number' && raw.trim() ? Number(raw) : raw
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function aggregateChart(entries: readonly ChartEntry[], metric: ChartMetric): number | null {
  if (metric === 'count') return entries.length
  let count = 0, sum = 0, average = 0, min = Infinity, max = -Infinity
  for (const { measure } of entries) {
    if (measure === null) continue
    count++
    sum += measure
    average = average * (1 - 1 / count) + measure / count
    min = Math.min(min, measure)
    max = Math.max(max, measure)
  }
  const value = metric === 'sum' ? sum : metric === 'average' ? average : metric === 'min' ? min : max
  return count && Number.isFinite(value) ? value : null
}

function compareCategories(a: Category, b: Category, descending = false) {
  if (a.key === 'empty' || b.key === 'empty') return Number(a.key === 'empty') - Number(b.key === 'empty')
  const difference = typeof a.order === 'number' && typeof b.order === 'number' ? a.order - b.order :
    titleOrder.compare(String(a.order ?? a.label), String(b.order ?? b.label))
  return difference * (descending ? -1 : 1)
}

function chartCategories(property: PropertySchema | undefined, unit: ChartDateUnit, relatedRows?: Record<string, BlockRecord>) {
  const choices = new Map((property?.options ?? []).map((choice, i) => [choice.value, {
    key: 'option:' + choice.id, label: choice.value, order: i, color: Object.hasOwn(choiceColors, choice.color) ? choiceColors[choice.color] : undefined
  } satisfies Category]))
  const type = property?.type
  const empty: Category = { key: 'empty', label: property ? 'No ' + property.name : 'Empty' }
  const check = (value: boolean): Category => ({ key: 'boolean:' + value, label: value ? 'Checked' : 'Unchecked', order: value ? 0 : 1 })
  const all: Category = { key: 'all', label: 'All records' }

  function category(raw: unknown): Category {
    if (!property) return all
    if (type === 'checkbox' || typeof raw === 'boolean') return check(raw === true)
    if (isFormulaPage(raw)) return { key: 'record:' + raw.id, label: raw.title }
    let day: string | undefined
    if (type === 'created_time' || type === 'last_edited_time') {
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        try { day = localToday(new Date(raw)) } catch (error) { if (!(error instanceof RangeError)) throw error }
      }
    } else if (type === 'date' || isDatabaseDate(raw)) day = (isDatabaseDate(raw) ? raw.start : String(raw ?? '')).slice(0, 10)
    if (day && isCalendarDay(day)) return dateCategory(day, unit)
    if (type === 'date' || type === 'created_time' || type === 'last_edited_time') return empty
    if (typeof raw === 'number' && Number.isFinite(raw)) return { key: 'number:' + raw, label: chartNumber.format(raw), order: raw }
    if (typeof raw !== 'string' || !raw.trim()) return empty
    if (type === 'relation') {
      const row = relatedRows?.[raw]
      return row?.alive ? { key: 'record:' + raw, label: richTextToPlainText(row.properties.title) || 'Untitled' } : empty
    }
    return choices.get(raw) ?? { key: 'text:' + raw, label: raw }
  }

  return {
    seeds: type === 'checkbox' ? [check(true), check(false)] :
      type === 'select' || type === 'multi_select' || type === 'status' ? [...choices.values()] : [],
    from(raw: unknown) {
      const values = Array.isArray(raw) && (type === 'multi_select' || type === 'relation') && raw.length ? raw : [raw]
      const resolved = new Map<string, Category>()
      for (const value of values) {
        const item = category(value)
        resolved.set(item.key, item)
      }
      return [...resolved.values()]
    }
  }
}

export function buildChartData(rows: BlockRecord[], schema: CollectionRecord['schema'], settings: ReturnType<typeof chartConfiguration>,
  relatedRows?: Record<string, BlockRecord>, relatedCollections?: Record<string, CollectionRecord>) {
  const buckets = new Map<string, { category: Category; entries: ChartEntry[]; series: Map<string, ChartEntry[]> }>()
  const seriesCategories = new Map<string, Category>()
  const dimension = settings.kind === 'number' ? undefined : settings.group
  const seriesField = settings.kind === 'number' || settings.kind === 'donut' ? undefined : settings.series
  const categories = chartCategories(dimension, settings.unit, relatedRows)
  const breakdown = chartCategories(seriesField, settings.unit, relatedRows)
  const ensure = (category: Category) => {
    const existing = buckets.get(category.key)
    if (existing) return existing
    const entry = { category, entries: [] as ChartEntry[], series: new Map<string, ChartEntry[]>() }
    buckets.set(category.key, entry)
    return entry
  }
  if (settings.showEmpty) for (const item of categories.seeds) ensure(item)
  const now = Date.now()
  const read = (row: BlockRecord, property: PropertySchema) => getRowPropertyRawValue(row, property.id, schema, relatedRows, now, relatedCollections)
  let overlappingSeries = false
  const entries = rows.map(row => {
    const value = settings.metric !== 'count' && settings.measure ? numberValue(read(row, settings.measure), settings.measure) : null
    const entry = { row, measure: value }
    const splits = seriesField ? breakdown.from(read(row, seriesField)) : []
    for (const split of splits) seriesCategories.set(split.key, split)
    const visibleSplits = splits.filter(split => !settings.hiddenSeries.has(split.key))
    if (visibleSplits.length > 1) overlappingSeries = true
    for (const item of categories.from(dimension ? read(row, dimension) : undefined)) {
      const bucket = ensure(item)
      if (!seriesField || visibleSplits.length) bucket.entries.push(entry)
      for (const split of visibleSplits) {
        const group = bucket.series.get(split.key) ?? []
        group.push(entry)
        bucket.series.set(split.key, group)
      }
    }
    return entry
  })

  const ordered = [...buckets.values()].map(({ category, entries: items }) => ({ ...category,
    color: category.color ?? stableColor(category.key), value: aggregateChart(items, settings.metric), entries: items }))
  ordered.sort((a, b) => {
    if (settings.sort === 'value_asc' || settings.sort === 'value_desc') {
      if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null)
      const diff = (a.value < b.value ? -1 : a.value > b.value ? 1 : 0) * (settings.sort === 'value_asc' ? 1 : -1)
      if (diff) return diff
    }
    return compareCategories(a, b, settings.sort === 'category_desc')
  })
  const points: ChartPoint[] = ordered.filter(point => !settings.hidden.has(point.key))
  const assigned = new Set<string>()
  const series: ChartSeries[] = [...seriesCategories.values()].sort((a, b) => compareCategories(a, b)).map(item => {
    const preferred = item.color ?? stableColor(item.key)
    const color = assigned.has(preferred) ? colors.find(candidate => !assigned.has(candidate)) ?? preferred : preferred
    assigned.add(color)
    return { key: item.key, label: item.label, color }
  })
  const visibleSeries = series.filter(item => !settings.hiddenSeries.has(item.key))
  const seriesByKey = new Map(visibleSeries.map(item => [item.key, item]))
  const seriesPoints: ChartSeriesPoint[] = []
  for (const point of points) for (const [key, items] of buckets.get(point.key)!.series) {
    const item = seriesByKey.get(key)!
    seriesPoints.push({ key: JSON.stringify([point.key, key]), category: point.key, series: key,
      label: point.label + ' · ' + item.label, color: item.color, entries: items, value: aggregateChart(items, settings.metric) })
  }
  const visible = settings.hidden.size || (seriesField && settings.hiddenSeries.size)
    ? [...new Map(points.flatMap(point => point.entries.map(entry => [entry.row.id, entry] as const))).values()] : entries
  return {
    categories: ordered, points, entries, series, activeSeries: Boolean(seriesField), visibleSeries, seriesPoints, overlappingSeries,
    dateGroups: ordered.some(point => point.key.startsWith('date:')) || series.some(item => item.key.startsWith('date:')),
    aggregate: aggregateChart(entries, settings.metric), visibleAggregate: aggregateChart(visible, settings.metric)
  }
}

export function chartScale(points: readonly { value: number | null }[]) {
  let min = 0, max = 0
  for (const { value } of points) if (value !== null) { min = Math.min(min, value); max = Math.max(max, value) }
  if (min === max) max = 1
  const multiplier = Math.max(Math.abs(min), Math.abs(max))
  const from = min / multiplier, to = max / multiplier
  const interval = (to - from) * 0.25 * multiplier
  const magnitude = 10 ** Math.floor(Math.log10(interval))
  const step = [1, 2, 2.5, 5, 10].reduce((nearest, next) =>
    Math.abs(next - interval / magnitude) < Math.abs(nearest - interval / magnitude) ? next : nearest) * magnitude
  const first = Math.ceil(min / step), last = Math.floor(max / step)
  const ticks = Number.isFinite(step) && step > 0 && last - first <= 10
    ? Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step)
    : Array.from({ length: 5 }, (_, i) => ((1 - i / 4) * from + (i / 4) * to) * multiplier)
  if (ticks[0] > min && (ticks[0] / multiplier - from) / (to - from) > 0.12) ticks.unshift(min)
  if (ticks.at(-1)! < max && (to - ticks.at(-1)! / multiplier) / (to - from) > 0.12) ticks.push(max)
  return {
    position: (value: number) => (value / multiplier - from) / (to - from),
    ticks
  }
}

export function layoutChartMarks(points: readonly ChartPoint[], splits: readonly ChartSeriesPoint[], series: readonly ChartSeries[], stack: boolean) {
  if (!series.length) return { stacked: false, overflowed: false, marks: points.map((point, index) => ({ point, index, slot: 0, start: 0, end: point.value })) }
  const indexByCategory = new Map(points.map((point, index) => [point.key, index]))
  const slots = new Map(series.map((item, index) => [item.key, index]))
  const marks: ChartMark[] = splits.map(point => ({
    point, index: indexByCategory.get(point.category)!, slot: slots.get(point.series)!, start: 0, end: point.value
  })).sort((a, b) => a.index - b.index || a.slot - b.slot)
  if (!stack) return { stacked: false, overflowed: false, marks }
  const totals = new Map<number, { positive: number; negative: number }>()
  for (const mark of marks) {
    if (mark.end === null) continue
    const totalsForCategory = totals.get(mark.index) ?? { positive: 0, negative: 0 }
    const direction = mark.end < 0 ? 'negative' : 'positive'
    const start = totalsForCategory[direction]
    const end = start + mark.end
    if (!Number.isFinite(end)) {
      return { stacked: false, overflowed: true, marks: marks.map(item => ({ ...item, start: 0, end: item.point.value })) }
    }
    mark.start = start
    mark.end = end
    totalsForCategory[direction] = end
    totals.set(mark.index, totalsForCategory)
  }
  return { stacked: true, overflowed: false, marks }
}
