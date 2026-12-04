import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { chartNumber, chartScale, layoutChartMarks, type ChartPoint, type ChartSeries, type ChartSeriesPoint } from './chart-data.js'
import { chartTypes } from './ChartSettings.js'

type SelectPoint = (point: ChartPoint, anchor: HTMLElement | SVGElement) => void
const textColor = 'var(--text-secondary)'
const faint = 'var(--border-subtle)'
const scientific = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumFractionDigits: 3 })
export const chartValue = (value: number | null) => value === null ? '—' :
  value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e9) ? scientific.format(value) : chartNumber.format(value)

function shorten(value: string, limit: number) {
  const chars = Array.from(value)
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : value
}

function PointMark({ point, select, children, category, series }: {
  point: ChartPoint; select: SelectPoint; children: ReactNode; category?: string; series?: string
}) {
  const label = point.label + ', ' + chartValue(point.value)
  return <g role="button" tabIndex={0} aria-label={label} aria-haspopup="dialog" data-chart-bucket={point.key}
    data-chart-category={category} data-chart-series={series}
    className="cursor-pointer outline-none hover:opacity-80 focus-visible:[&_[data-chart-mark]]:stroke-[var(--text-primary)] focus-visible:[&_[data-chart-mark]]:stroke-2"
    onClick={event => select(point, event.currentTarget)} onKeyDown={event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      event.stopPropagation()
      select(point, event.currentTarget)
    }}><title>{label}</title>{children}</g>
}

export function AxisChart({ points, kind, select, series, splits, stack }: {
  points: ChartPoint[]
  kind: 'bar' | 'horizontal_bar' | 'line'
  select: SelectPoint
  series: ChartSeries[]
  splits: ChartSeriesPoint[]
  stack: boolean
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [clientWidth, setWidth] = useState(560)
  useLayoutEffect(() => {
    const node = scroller.current
    if (!node) return
    const measure = () => setWidth(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const horizontal = kind === 'horizontal_bar'
  const { marks, stacked, overflowed } = useMemo(() => layoutChartMarks(points, splits, series, stack && kind !== 'line'), [points, splits, series, stack, kind])
  const scale = useMemo(() => chartScale(marks.map(mark => ({ value: mark.end }))), [marks])
  const slots = kind === 'line' || stacked ? 1 : Math.max(1, series.length)
  const left = horizontal ? Math.min(162, Math.max(96, clientWidth * 0.25)) : 68
  const right = horizontal && !series.length ? 60 : 24
  const top = 20
  const bottom = horizontal ? 34 : 38
  const width = Math.max(clientWidth, horizontal ? 380 : left + right + points.length * Math.max(58, slots * 17))
  const height = horizontal ? Math.max(150, top + bottom + points.length * Math.max(36, slots * 17)) : 250
  const base = height - bottom
  const plotWidth = width - left - right
  const plotHeight = base - top
  const space = (horizontal ? plotHeight : plotWidth) / points.length
  const x = (value: number) => left + scale.position(value) * plotWidth
  const y = (value: number) => base - scale.position(value) * plotHeight
  const center = (index: number) => (horizontal ? top : left) + (index + 0.5) * space
  const zero = horizontal ? x(0) : y(0)
  const band = space * 0.76 / slots
  const thickness = Math.min(horizontal ? 25 : 52, band * 0.83)
  const lines = new Map<number, { last: number; commands: string[] }>()
  if (kind === 'line') for (const mark of marks) {
    if (mark.end === null) continue
    const line = lines.get(mark.slot) ?? { last: -2, commands: [] }
    line.commands.push((line.last === mark.index - 1 ? 'L ' : 'M ') + center(mark.index) + ',' + y(mark.end))
    line.last = mark.index
    lines.set(mark.slot, line)
  }

  return <>
    {overflowed && <p role="status" className="px-1 text-xs text-[var(--text-secondary)]">These totals exceed the chart axis range. Bars are shown side by side.</p>}
    <div ref={scroller} className="topia-scroller max-h-[420px] overflow-auto" data-chart-scroll>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={chartTypes[kind]}
        data-chart-bar-mode={kind === 'line' ? undefined : stacked ? 'stacked' : 'grouped'} className="block max-w-none">
        {scale.ticks.map((value, index) => horizontal ? <g key={index} aria-hidden>
          <line x1={x(value)} x2={x(value)} y1={top} y2={base} stroke={faint} />
          <text x={x(value)} y={base + 20} textAnchor="middle" fontSize="11" fill={textColor}>{chartValue(value)}</text>
        </g> : <g key={index} aria-hidden>
          <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke={faint} />
          <text x={left - 8} y={y(value) + 4} textAnchor="end" fontSize="11" fill={textColor}>{chartValue(value)}</text>
        </g>)}
        <line data-chart-zero aria-hidden stroke="var(--border-strong)" x1={horizontal ? zero : left} x2={horizontal ? zero : width - right}
          y1={horizontal ? top : zero} y2={horizontal ? base : zero} />
        {points.map((point, index) => horizontal
          ? <text key={point.key} aria-hidden x={left - 8} y={center(index) + 4} textAnchor="end" fontSize="12" fill={textColor}>
            {shorten(point.label, left > 140 ? 13 : 8)}
          </text>
          : <text key={point.key} aria-hidden x={center(index)} y={height - 13} textAnchor="middle" fontSize="11" fill={textColor}>
            {shorten(point.label, Math.min(16, Math.floor(space / 9)))}
          </text>)}
        {[...lines].map(([slot, line]) => <path key={slot} data-chart-line-series={series[slot]?.key}
          d={line.commands.join(' ')} aria-hidden fill="none" stroke={series[slot]?.color ?? 'var(--accent-blue)'} strokeWidth="2" strokeLinejoin="round" />)}
        {marks.map(({ point, index, slot, start, end }) => {
          const mid = center(index) + (slots > 1 ? (slot - (slots - 1) / 2) * band : 0)
          const project = horizontal ? x : y
          const at = project(end ?? 0)
          const origin = project(start)
          const length = Math.max(2, Math.abs(at - origin))
          const edge = Math.min(at, origin)
          const fill = end === null ? 'var(--bg-canvas)' : point.color
          const stroke = end === null ? point.color : undefined
          return <PointMark key={point.key} point={point} select={select} category={points[index].key} series={series[slot]?.key}>
            {horizontal ? <>
              <rect x={edge} y={mid - thickness / 2} width={length} height={thickness} rx={stacked ? 0 : 3}
                fill={fill} stroke={stroke} data-chart-mark />
              {!series.length && <text x={width - 6} y={mid + 4} textAnchor="end" fontSize="11" fill={textColor}>{chartValue(point.value)}</text>}
            </> : <>
              {kind === 'line' ? <circle cx={mid} cy={at} r={end === null ? 3 : 4} fill={fill} stroke={stroke} data-chart-mark /> :
                <rect x={mid - thickness / 2} y={edge} width={thickness} height={length} rx={stacked ? 0 : 3}
                  fill={fill} stroke={stroke} data-chart-mark />}
              {!series.length && <text x={mid} y={at + ((end ?? 0) < 0 ? 14 : -7)} textAnchor="middle" fontSize="11" fill={textColor}>
                {chartValue(point.value)}
              </text>}
            </>}
          </PointMark>
        })}
      </svg>
    </div>
  </>
}

export function DonutChart({ points, measure, measureLabel, select }: { points: ChartPoint[]; measure: number | null; measureLabel: string; select: SelectPoint }) {
  const signed = points.some(point => (point.value ?? 0) < 0)
  const max = points.reduce((value, point) => Math.max(value, point.value ?? 0), 0)
  const total = !signed && max > 0 ? points.reduce((value, point) => value + (point.value ?? 0) / max, 0) : 0
  const ratio = (value: number | null) => total > 0 ? (value ?? 0) / max / total : 0
  const radius = 66
  const circumference = 2 * Math.PI * radius
  let offset = 0
  return <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 py-2">
    {signed ? <p role="status" className="max-w-48 text-sm text-[var(--text-secondary)]">Donut slices require nonnegative values.</p> :
      <svg width="192" height="192" viewBox="0 0 192 192" role="group" aria-label="Donut chart" className="shrink-0">
        <circle cx="96" cy="96" r={radius} fill="none" stroke={faint} strokeWidth="24" />
        {points.map(point => {
          const length = ratio(point.value) * circumference
          const start = offset
          offset += length
          if (!length) return null
          return <PointMark key={point.key} point={point} select={select}>
            <circle cx="96" cy="96" r={radius} fill="none" stroke={point.color} strokeWidth="24" data-chart-mark
              strokeDasharray={`${length} ${circumference}`} strokeDashoffset={-start} transform="rotate(-90 96 96)" />
          </PointMark>
        })}
        <text x="96" y="96" textAnchor="middle" fontSize="21" fontWeight="600" fill="currentColor">{chartValue(measure)}</text>
        <text x="96" y="114" textAnchor="middle" fontSize="11" fill={textColor}>{measureLabel}</text>
      </svg>}
    <div className="topia-scroller max-h-64 min-w-44 max-w-full space-y-0.5 overflow-y-auto">
      {points.map(point => <button key={point.key} type="button" data-chart-legend={point.key} aria-haspopup="dialog"
        className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-hover)]"
        onClick={event => select(point, event.currentTarget)}>
        <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: point.color }} />
        <span className="min-w-0 flex-1 truncate" title={point.label}>{point.label}</span>
        <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">{chartValue(point.value)}{total > 0 ? ` · ${Math.round(ratio(point.value) * 100)}%` : ''}</span>
      </button>)}
    </div>
  </div>
}
