import { PageIcon } from '@topia/core/page-icon'
import { useMemo, useRef, useState, type DragEvent } from 'react'
import type { PropertyRelationships, UpdateFormulaProperty } from '../types.js'
import { ChevronDown, ChevronRight, FileText, GripVertical, Plus } from 'lucide-react'
import {
  applyTableOrder,
  getBoardGroups,
  getBoardRowGroups,
  requestsNewTab, richTextToPlainText,
  type BlockProperties,
  type BlockRecord,
  type BoardGroup,
  type BoardSettingsEdit,
  type BoardSubgroupMove,
  type CollectionRecord,
  type CollectionViewRecord,
  type DatabaseRecordColors,
  type PropertySchema
} from '@topia/core/shared'
import { getOptionColorClass, getOptionDotClass, PropertyCell } from '../components/PropertyCell.js'
import { SubItemCardList } from '../components/SubItemControls.js'
import { useCardAttachmentDrop } from './use-card-attachment-drop.js'
import type { SubItemCardRow } from './sub-item-layout.js'

const CARD_MIME = 'application/x-topia-board-card'
const COLUMN_MIME = 'application/x-topia-board-column'
const columnWidths = {
  small: 'w-[216px]',
  medium: 'w-[260px]',
  large: 'w-[328px]'
}

type ColumnMove = Omit<Extract<BoardSettingsEdit, { kind: 'move' }>, 'kind'>

type Drag =
  | { kind: 'card'; rowId: string; group: BoardGroup; lane: BoardGroup }
  | { kind: 'column'; groupId: string }

type Drop =
  | { kind: 'card'; groupId: string; laneId: string; beforeId: string | null }
  | { kind: 'column'; groupId: string; side: 'before' | 'after' }

interface BoardViewProps {
  collection: CollectionRecord
  view: CollectionViewRecord
  rows: BlockRecord[]
  conditionalColors?: ReadonlyMap<string, DatabaseRecordColors>
  cardSubItems?: ReadonlyMap<string, readonly SubItemCardRow[]>
  properties: PropertySchema[]
  groupProperty?: PropertySchema
  subgroupProperty?: PropertySchema
  relatedRowsById?: Record<string, BlockRecord>
  relationships?: PropertyRelationships
  onUpdateFormula?: UpdateFormulaProperty
  onMoveRow: (rowId: string, group: string | null, beforeId: string | null, sourceGroup: string | null, subgroup: BoardSubgroupMove) => void
  onToggleSubgroup: (propertyId: string, groupId: string, collapsed: boolean) => Promise<void>
  onMoveColumn: (move: ColumnMove) => Promise<void>
  onUpdateCell: (rowId: string, propId: string, value: unknown) => void
  onCreateRow: (initialProps?: BlockProperties) => void
  onOpenRow: (rowId: string, newTab?: boolean) => void
}

function dropBefore(column: HTMLElement, y: number, movingId: string): string | null {
  for (const card of column.querySelectorAll<HTMLElement>('[data-board-row]')) {
    const id = card.dataset.boardRow!
    const bounds = card.getBoundingClientRect()
    if (id !== movingId && y < bounds.top + bounds.height / 2) return id
  }
  return null
}

function groupAxis(property: PropertySchema | undefined, order?: string[]) {
  const groups = applyTableOrder(getBoardGroups(property), order)
  const byValue = new Map(groups.map(group => [group.value, group.id]))
  const known = new Set(groups.flatMap(group => group.value === null ? [] : [group.value]))
  return { groups, membership: (row: BlockRecord) =>
    getBoardRowGroups(property && row.properties[property.id], known, property?.type === 'multi_select').map(value => byValue.get(value)!) }
}

function groupValue(property: PropertySchema, value: string | null) {
  return property.type === 'multi_select' ? (value === null ? [] : [value]) : value
}

export function BoardView({
  collection, view, rows, conditionalColors, cardSubItems, properties, groupProperty, subgroupProperty, relatedRowsById, relationships,
  onMoveRow, onMoveColumn, onToggleSubgroup, onUpdateCell, onUpdateFormula, onCreateRow, onOpenRow
}: BoardViewProps) {
  const board = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const dropField = properties.find(property => property.type === 'files') ??
    Object.values(collection.schema).find(property => property.type === 'files')
  const attachmentDrop = useCardAttachmentDrop(dropField, relationships?.attachments)
  const propertyId = groupProperty?.id
  const grouping = view.query.group_by?.property === propertyId ? view.query.group_by : undefined
  const subGrouping = view.query.sub_group_by?.property === subgroupProperty?.id ? view.query.sub_group_by : undefined
  const sorted = Boolean(view.query.sorts?.length)
  const columnOrder = grouping ? view.format.board_group_order : undefined
  const rowOrder = view.format.board_order
  const { columns, lanes, occupiedColumns, laneCounts, cells } = useMemo(() => {
    const columns = groupAxis(groupProperty, columnOrder)
    const lanes = groupAxis(subgroupProperty)
    const occupiedColumns = new Map<string, number>()
    const laneCounts = new Map<string, number>()
    const cells = new Map<string, Map<string, BlockRecord[]>>()
    for (const row of sorted ? rows : applyTableOrder(rows, rowOrder)) {
      const memberships = columns.membership(row)
      for (const group of memberships) occupiedColumns.set(group, (occupiedColumns.get(group) ?? 0) + 1)
      for (const lane of lanes.membership(row)) {
        laneCounts.set(lane, (laneCounts.get(lane) ?? 0) + 1)
        const cell = cells.get(lane) ?? new Map<string, BlockRecord[]>()
        cells.set(lane, cell)
        for (const group of memberships) {
          const members = cell.get(group) ?? []
          members.push(row)
          cell.set(group, members)
        }
      }
    }
    return { columns, lanes, occupiedColumns, laneCounts, cells }
  }, [columnOrder, groupProperty, rowOrder, rows, sorted, subgroupProperty])

  const hidden = new Set(grouping ? view.format.board_hidden_groups : undefined)
  const collapsed = new Set(subGrouping?.collapsed)
  const exposedColumns = columns.groups.filter(group => !hidden.has(group.id))
  const populatedLanes = new Set(lanes.groups.filter(lane =>
    exposedColumns.some(group => cells.get(lane.id)?.has(group.id))).map(lane => lane.id))
  const visible = (axis: BoardGroup[], occupied: (id: string) => boolean, hideEmpty: boolean) => {
    if (!hideEmpty) return axis
    const nonempty = axis.filter(group => occupied(group.id))
    // Expose empty destinations at the end, keeping the source card's position stable while dragging.
    return drag?.kind === 'card' ? [...nonempty, ...axis.filter(group => !occupied(group.id))] : nonempty
  }
  const groups = visible(exposedColumns, id => occupiedColumns.has(id), Boolean(grouping?.hide_empty))
  const visibleLanes = visible(lanes.groups, id => populatedLanes.has(id), Boolean(subGrouping?.hide_empty))
  const colored = view.format.board_color_columns !== false
  const columnWidth = columnWidths[view.format.card_size ?? 'medium'] ?? columnWidths.medium

  function endDrag() {
    setDrag(null)
    setDrop(null)
  }

  function targetAt(event: DragEvent<HTMLDivElement>, group: BoardGroup, lane?: BoardGroup): Drop | null {
    if ((!subgroupProperty || !lane) && drag?.kind === 'column' && drag.groupId !== group.id && event.dataTransfer.types.includes(COLUMN_MIME)) {
      const bounds = event.currentTarget.getBoundingClientRect()
      return { kind: 'column', groupId: group.id, side: event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after' }
    }
    if (lane && drag?.kind === 'card' && event.dataTransfer.types.includes(CARD_MIME) &&
        (!sorted || drag.group.id !== group.id || drag.lane.id !== lane.id)) {
      return { kind: 'card', groupId: group.id, laneId: lane.id,
        beforeId: sorted ? null : dropBefore(event.currentTarget, event.clientY, drag.rowId) }
    }
    return null
  }

  function moveColumn(groupId: string, targetId: string, side: ColumnMove['side'], restoreFocus = false) {
    if (!propertyId) return
    void onMoveColumn({ propertyId, groupId, targetId, side }).then(() => {
      if (!restoreFocus) return
      requestAnimationFrame(() => {
        const handle = board.current?.querySelector<HTMLElement>(`[data-board-column-handle="${CSS.escape(groupId)}"]`)
        if (handle && (document.activeElement === document.body || document.activeElement === handle)) {
          handle.focus({ preventScroll: true })
          handle.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }
      })
    })
  }

  function dragHandlers(group: BoardGroup, lane?: BoardGroup, colRows: BlockRecord[] = []) {
    return {
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        const target = targetAt(event, group, lane)
        if (!target) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setDrop(previous => previous?.groupId === target.groupId &&
          (previous.kind === 'card' && target.kind === 'card' && previous.laneId === target.laneId && previous.beforeId === target.beforeId ||
           previous.kind === 'column' && target.kind === 'column' && previous.side === target.side) ? previous : target)
      },
      onDragLeave: (event: DragEvent<HTMLDivElement>) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          setDrop(previous => previous?.groupId === group.id &&
            (previous.kind === 'column' || previous.laneId === lane?.id) ? null : previous)
        }
      },
      onDrop: (event: DragEvent<HTMLDivElement>) => {
        const target = targetAt(event, group, lane)
        if (!target) return
        event.preventDefault()
        event.stopPropagation()
        endDrag()
        if (drag?.kind === 'column' && target.kind === 'column') moveColumn(drag.groupId, group.id, target.side)
        else if (drag?.kind === 'card' && target.kind === 'card' && lane) {
          const from = colRows.findIndex(row => row.id === drag.rowId)
          if (drag.group.id !== group.id || drag.lane.id !== lane.id || from === -1 || (colRows[from + 1]?.id ?? null) !== target.beforeId) {
            onMoveRow(drag.rowId, group.value, target.beforeId, drag.group.value,
              { propertyId: subgroupProperty?.id ?? null, source: drag.lane.value, target: lane.value })
          }
        }
      }
    }
  }

  function columnHeader(group: BoardGroup, index: number, count: number, create?: () => void) {
    const columnDrop = drop?.kind === 'column' && drop.groupId === group.id ? drop.side : undefined
    return <div className="relative flex min-w-0 items-center gap-1">
      {columnDrop && <span aria-hidden className={`pointer-events-none absolute inset-y-0 z-10 w-0.5 rounded-full bg-[var(--accent-blue)] ${columnDrop === 'before' ? '-left-[7px]' : '-right-[7px]'}`} />}
      {groupProperty && <button type="button" draggable data-board-column-handle={group.id}
        aria-label={`Move ${group.label} column`} title="Drag to move column or use the arrow keys"
        className="grid size-6 shrink-0 cursor-grab place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)] active:cursor-grabbing"
        onDragStart={event => {
          event.stopPropagation()
          event.dataTransfer.setData(COLUMN_MIME, group.id)
          event.dataTransfer.effectAllowed = 'move'
          setDrag({ kind: 'column', groupId: group.id })
        }}
        onDragEnd={endDrag}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
          const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
          if (!step) return
          event.preventDefault()
          event.stopPropagation()
          const target = groups[index + step]
          if (target) moveColumn(group.id, target.id, step < 0 ? 'before' : 'after', true)
        }}>
        <GripVertical size={14} aria-hidden />
      </button>}
      <span title={group.label} className={'flex min-w-0 items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium ' + getOptionColorClass(group.color)}>
        <span className={'size-1.5 shrink-0 rounded-full ' + getOptionDotClass(group.color)} aria-hidden />
        <span className="truncate">{group.label}</span>
      </span>
      <span className="text-xs text-[var(--text-muted)]">{count}</span>
      {create && <button type="button" aria-label={`New card in ${group.label}`} onClick={create}
        className="ml-auto grid size-6 shrink-0 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
        <Plus size={14} aria-hidden />
      </button>}
    </div>
  }

  function renderColumn(group: BoardGroup, lane: BoardGroup, index: number) {
    const colRows = cells.get(lane.id)?.get(group.id) ?? []
    const cardDrop = drop?.kind === 'card' && drop.groupId === group.id && drop.laneId === lane.id ? drop : null
    const tint = colored && group.value !== null
    const create = () => {
      const initial: BlockProperties = {}
      if (groupProperty) initial[groupProperty.id] = groupValue(groupProperty, group.value)
      if (subgroupProperty) initial[subgroupProperty.id] = groupValue(subgroupProperty, lane.value)
      onCreateRow(initial)
    }
    return <div key={group.id} data-board-group-id={group.id} data-board-column={group.value ?? '__none__'}
      data-column-color={tint ? group.color : undefined}
      {...dragHandlers(group, lane, colRows)}
      className={`relative isolate flex shrink-0 flex-col rounded-lg bg-[var(--bg-sidebar)]/60 p-2 ${columnWidth} ${cardDrop ? 'ring-1 ring-[var(--accent-blue)]' : ''}`}>
      {tint && <div aria-hidden className={'pointer-events-none absolute inset-0 -z-10 rounded-lg opacity-40 ' + getOptionColorClass(group.color)} />}
      {!subgroupProperty && <div className="mb-2">{columnHeader(group, index, colRows.length, create)}</div>}
      <div className="space-y-2">
        {colRows.map(row => {
          const insertBefore = cardDrop?.beforeId === row.id
          const subItems = cardSubItems?.get(row.id)
          return <div key={row.id} data-board-row={row.id} data-record-navigation-id={row.id} draggable={!row.format.page_locked} data-drop-before={insertBefore || undefined}
            data-conditional-color={conditionalColors?.get(row.id)?.record}
            data-card-attachment-drop={attachmentDrop.active === row.id || undefined}
            onDragOver={event => { attachmentDrop.over(event, row) }}
            onDragLeave={event => attachmentDrop.leave(event, row.id)}
            onDrop={event => { attachmentDrop.drop(event, row) }}
            onDragStart={event => {
              if (row.format.page_locked || event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]')) {
                event.preventDefault()
                return
              }
              event.stopPropagation()
              event.dataTransfer.setData(CARD_MIME, row.id)
              event.dataTransfer.effectAllowed = 'move'
              setDrag({ kind: 'card', rowId: row.id, group, lane })
            }}
            onDragEnd={endDrag}
            onClick={event => onOpenRow(row.id, requestsNewTab(event))}
            style={insertBefore ? { boxShadow: '0 -3px var(--accent-blue)' } : undefined}
            className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 shadow-xs hover:shadow-md data-[card-attachment-drop=true]:outline-2 data-[card-attachment-drop=true]:outline-[var(--accent-blue)]">
            <button type="button" className="flex w-full cursor-pointer items-center gap-1.5 rounded text-left text-[13.5px] font-medium text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)]"
              onClick={event => { event.stopPropagation(); onOpenRow(row.id, requestsNewTab(event)) }}>
              <span className="shrink-0" aria-hidden>
                {<PageIcon value={row.format.page_icon} fallback={<FileText size={13} className="text-[var(--text-muted)]" />} />}
              </span>
              <span className="truncate">
                {richTextToPlainText(row.properties.title) || <span data-page-find-ignore="">Untitled</span>}
              </span>
            </button>
            {properties.length > 0 && <div className="mt-2 space-y-1" onClick={event => event.stopPropagation()}>
              {properties.map(property => <div key={property.id} data-card-property={property.id} className="text-xs">
                <PropertyCell row={row} property={property} schema={collection.schema} relatedRowsById={relatedRowsById} relationships={relationships}
                  onUpdateFormula={onUpdateFormula && ((expression, expected) => onUpdateFormula(property.id, expression, expected))}
                  compact onChange={value => onUpdateCell(row.id, property.id, value)} onOpenRelatedRow={onOpenRow} />
              </div>)}
            </div>}
            {subItems?.length ? <div className="mt-2"><SubItemCardList rows={subItems} onOpen={onOpenRow} /></div> : null}
          </div>
        })}
      </div>
      {cardDrop && !sorted && cardDrop.beforeId === null && <div data-drop-end="" className="mt-1 h-0.5 bg-[var(--accent-blue)]" />}
      <button type="button" onClick={create} aria-label={subgroupProperty ? `New card in ${group.label}, ${lane.label}` : undefined}
        className="mt-2 flex items-center gap-1 rounded px-2 py-1.5 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)]">
        <Plus size={13} aria-hidden /> New
      </button>
    </div>
  }

  return <div ref={board} data-board="" className="topia-scroller overflow-x-auto border-t border-[var(--border-subtle)] p-3">
    {attachmentDrop.error && <p role="alert" className="px-2 py-1 text-xs text-[var(--accent-red)]">{attachmentDrop.error}</p>}
    {!groups.length || !visibleLanes.length ? <p className="px-2 py-1 text-xs text-[var(--text-muted)]">No visible groups</p> :
      !subgroupProperty ? <div className="flex items-stretch gap-3">{groups.map((group, index) => renderColumn(group, lanes.groups[0], index))}</div> :
      <div className="w-max min-w-full space-y-3" data-board-subgroups="">
        <div className="flex gap-3">
          {groups.map((group, index) => <div key={group.id} data-board-column-heading={group.id}
            {...dragHandlers(group)} className={columnWidth + ' shrink-0 px-2'}>
            {columnHeader(group, index, occupiedColumns.get(group.id) ?? 0)}
          </div>)}
        </div>
        {visibleLanes.map(lane => <section key={lane.id} data-board-subgroup-id={lane.id} className="border-t border-[var(--border-subtle)] pt-2">
          <button type="button" aria-expanded={!collapsed.has(lane.id)}
            className="sticky left-0 mb-2 flex items-center gap-2 rounded px-1.5 py-1 text-[13px] font-medium hover:bg-[var(--bg-hover)]"
            onClick={() => void onToggleSubgroup(subgroupProperty.id, lane.id, !collapsed.has(lane.id))}>
            {collapsed.has(lane.id) ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            <span className={'size-1.5 rounded-full ' + getOptionDotClass(lane.color)} aria-hidden />
            {lane.label}<span className="text-xs font-normal text-[var(--text-muted)]">{laneCounts.get(lane.id) ?? 0}</span>
          </button>
          {!collapsed.has(lane.id) && <div className="flex items-stretch gap-3">
            {groups.map((group, index) => renderColumn(group, lane, index))}
          </div>}
        </section>)}
      </div>}
  </div>
}
