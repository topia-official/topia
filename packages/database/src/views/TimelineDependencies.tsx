import { memo, useId, useLayoutEffect, useMemo } from 'react'
import { taskDependencyIds, type BlockRecord, type DatabaseDependencies, type DependencyScheduling } from '@topia/core/shared'
import { RelationChoices } from '../components/RelationChoices.js'
import { useViewPopover } from '../components/use-view-popover.js'
import type { DependencyDragPreview } from './use-timeline-dependency-drag.js'

export type TimelineDependencyDirection = 'predecessor' | 'successor'

export interface TimelineDependencyControls {
  config: DatabaseDependencies
  scheduling?: DependencyScheduling
  collectionId: string
  candidates: BlockRecord[]
  onLink: (rowId: string, targetId: string, direction: TimelineDependencyDirection, linked: boolean) => Promise<BlockRecord>
}

export function TimelineDependencyPicker({ anchor, row, direction, controls, onClose, onOpen }: {
  anchor: HTMLButtonElement
  row: BlockRecord
  direction: TimelineDependencyDirection
  controls: TimelineDependencyControls
  onClose: (restoreFocus: boolean) => void
  onOpen: (id: string, newTab?: boolean) => void
}) {
  const panel = useViewPopover(anchor, onClose)
  const outgoing = direction === 'successor'
  const property = outgoing ? controls.config.successor_property : controls.config.predecessor_property
  const relatedRows = useMemo(() => Object.fromEntries(controls.candidates.filter(candidate => candidate.id !== row.id)
    .map(candidate => [candidate.id, candidate])), [controls.candidates, row.id])
  useLayoutEffect(() => { panel.current?.querySelector('input')?.focus({ preventScroll: true }) }, [panel])

  return <div ref={panel} popover="manual" role="dialog" aria-label="Task dependencies" data-db-popup="taskDependencies"
    className="fixed inset-auto m-0 max-h-[calc(100vh-12px)] w-64 max-w-[calc(100vw-12px)] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] shadow-xl">
    <RelationChoices row={row} propertyId={property} label={outgoing ? 'Blocking' : 'Blocked by'}
      targetCollection={controls.collectionId} relatedRows={relatedRows} onClose={onClose} onOpenRow={onOpen}
      onSetLink={(id, linked) => controls.onLink(row.id, id, direction, linked)} />
  </div>
}

function dependencyPath(from: { x: number; y: number }, to: { x: number; y: number }, width: number) {
  const distance = to.x - from.x
  const middle = (from.y + to.y) / 2
  return distance >= 16
    ? `M ${from.x},${from.y} H ${from.x + distance / 2} V ${to.y} H ${to.x}`
    : `M ${from.x},${from.y} H ${Math.min(width - 1, from.x + 8)} V ${middle} H ${Math.max(0, to.x - 8)} V ${to.y} H ${to.x}`
}

export function TimelineDependencyPreview({ preview, width, height }: {
  preview: DependencyDragPreview
  width: number
  height: number
}) {
  const arrow = useId()
  const state = preview.target?.state
  return <svg aria-hidden="true" width={width} height={height} fill="none" stroke="currentColor" strokeWidth={1.5}
    data-timeline-connection-preview data-link-target-state={state}
    className={'pointer-events-none absolute top-0 left-0 z-30 ' + (state === 'cycle' ? 'text-[var(--accent-red)]' :
      state === 'self' || state === 'linked' ? 'text-[var(--text-muted)]' : 'text-[var(--accent-blue)]')}>
    <defs><marker id={arrow} markerWidth={8} markerHeight={8} refX={7} refY={4} orient="auto">
      <path d="M 1,1 L 7,4 L 1,7" strokeLinecap="round" strokeLinejoin="round" />
    </marker></defs>
    <path d={dependencyPath(preview.from, preview.to, width)} markerEnd={`url(#${arrow})`} strokeDasharray={state === 'available' ? undefined : '4 3'} />
  </svg>
}

export const TimelineDependencyLines = memo(function TimelineDependencyLines({ tasks, predecessorProperty, width, rowHeight, headerHeight }: {
  tasks: Array<{ row: BlockRecord; bar?: { left: number; width: number } }>
  predecessorProperty: string
  width: number
  rowHeight: number
  headerHeight: number
}) {
  const arrow = useId()
  const bars = new Map(tasks.flatMap(({ row, bar }, index) => bar
    ? [[row.id, { start: bar.left, end: bar.left + bar.width, y: headerHeight + (index + 0.5) * rowHeight }] as const] : []))
  const paths = tasks.flatMap(({ row }) => {
    const target = bars.get(row.id)
    if (!target) return []
    return taskDependencyIds(row, predecessorProperty).flatMap(id => {
      const source = bars.get(id)
      if (!source || source === target) return []
      const d = dependencyPath({ x: source.end - 1, y: source.y }, { x: target.start + 1, y: target.y }, width)
      return [<path key={`${id}-${row.id}`} d={d} markerEnd={`url(#${arrow})`} data-dependency-from={id} data-dependency-to={row.id} />]
    })
  })
  if (!paths.length) return null

  return <svg aria-hidden="true" width={width} height={headerHeight + tasks.length * rowHeight} fill="none" stroke="currentColor"
    data-timeline-dependencies className="pointer-events-none absolute top-0 left-0 z-10 text-[var(--text-muted)]">
    <defs><marker id={arrow} markerWidth={8} markerHeight={8} refX={7} refY={4} orient="auto">
      <path d="M 1,1 L 7,4 L 1,7" strokeLinecap="round" strokeLinejoin="round" />
    </marker></defs>
    {paths}
  </svg>
})
