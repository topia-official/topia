import { useDatabaseLayer } from '../use-database-layer.js'
import type { PropertyRelationships, UpdateFormulaProperty } from '../types.js'
import { FormulaEditor, FormulaFields } from '../components/FormulaFields.js'
import { DatabaseButtonEditor } from '../components/DatabaseButtonEditor.js'
import { getRollupFieldChoices, RollupFields } from '../components/RollupFields.js'
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { GripVertical, Plus, Trash2 } from 'lucide-react'
import {
  validateFormula,
  subItemParentId,
  computeColumnAggregation,
  attachmentDisplayName,
  getRowPropertyRawValue,
  getViewPropertyLayout,
  readDatabaseAttachments,
  type BlockProperties,
  type BlockRecord,
  type CollectionRecord,
  type CollectionViewRecord,
  type DatabaseOptionEdit,
  type DatabaseRecordColors,
  type DatabaseButtonConfig,
  type DatabasePropertyPlacement,
  type DatabaseCellChange,
  type DatabaseCellUpdateOptions,
  type RollupConfiguration,
  type PropertySchema,
  type PropertyType
} from '@topia/core/shared'
import { PropertyCell } from '../components/PropertyCell.js'

import { CalculateMenu } from './CalculateMenu.js'
import { TableColumnHeader, type ColumnActions } from './TableColumnHeader.js'
import { TableGridCell } from './TableGridCell.js'
import type { RecordActionTarget } from './RecordActions.js'
import { SubItemToggle, type SubItemViewControls } from '../components/SubItemControls.js'
import { TableGroupRow } from './TableGroupRow.js'
import type { TableGroup } from './table-groups.js'
import { frozenCellProps, type FrozenColumn } from './table-frozen-columns.js'
import { revealTableCell } from './table-scroll.js'
import { useStickyTableHeader } from './use-sticky-table-header.js'

import { gridCellText, gridClipboardCell, parsePastedCell, readGridClipboard, writeGridClipboard, type GridClipboardCell } from './table-clipboard.js'
import { gridFillChanges, inGridArea, type GridArea, type GridFill } from './table-fill.js'
import { useTableDragFill } from './use-table-drag-fill.js'

// The left gutter contains row selection and reorder controls.
const ROW_GUTTER = 40
const MIN_SCROLLABLE_WIDTH = 96

const NEW_PROP_TYPES: Array<{ type: PropertyType; label: string }> = [
  { type: 'text', label: 'Text' },
  { type: 'number', label: 'Number' },
  { type: 'select', label: 'Select' },
  { type: 'multi_select', label: 'Multi-select' },
  { type: 'status', label: 'Status' },
  { type: 'date', label: 'Date' },
  { type: 'checkbox', label: 'Checkbox' },
  { type: 'files', label: 'Files & media' },
  { type: 'url', label: 'URL' },
  { type: 'email', label: 'Email' },
  { type: 'phone_number', label: 'Phone' },
  { type: 'unique_id', label: 'ID' },
  { type: 'relation', label: 'Relation (双向关联)' },
  { type: 'rollup', label: 'Rollup (关联汇总)' },
  { type: 'formula', label: 'Formula 2.0 (公式)' },
  { type: 'button', label: 'Button' }
]

interface TableViewProps {
  columns: ColumnActions
  collection: CollectionRecord
  view: CollectionViewRecord
  rows: BlockRecord[]
  conditionalColors?: ReadonlyMap<string, DatabaseRecordColors>
  groups?: TableGroup[]
  calculationRows: BlockRecord[]
  toolbarRef: RefObject<HTMLDivElement | null>
  properties: PropertySchema[]
  selectedRowIds: string[]
  onSelectRows: (ids: string[]) => void
  relatedRowsById?: Record<string, BlockRecord>
  availableCollections?: CollectionRecord[]
  relationships?: PropertyRelationships
  subItems?: SubItemViewControls
  onUpdateCell: (rowId: string, propId: string, value: unknown) => void
  onUpdateCells: (changes: DatabaseCellChange[], createRowIds?: string[], options?: DatabaseCellUpdateOptions) => Promise<void>
  onCreateRow: (initial?: BlockProperties) => Promise<string | undefined>
  onToggleGroup: (key: string, collapsed: boolean) => Promise<boolean>
  onMoveToGroup: (row: BlockRecord, group: TableGroup) => void
  onMoveRow: (rowId: string, targetId: string, side: 'before' | 'after') => void
  onDuplicateRows: (rowIds: string[]) => Promise<void>
  onRecordMenu: (target: RecordActionTarget) => void
  onDeleteRows: (rowIds: string[]) => void
  onDeleteRow: (rowId: string) => void
  onOpenRow: (rowId: string, newTab?: boolean) => void
  onEditOption: (propertyId: string, optionId: string, edit: DatabaseOptionEdit) => Promise<void>
  onCreateAndSelectOption: (propertyId: string, rowId: string, name: string) => Promise<void>
  onAddProperty: (
    name: string,
    type: PropertyType,
    extra?: {
      targetCollectionId?: string
      dualProperty?: boolean
      formulaExpression?: string
      rollup?: RollupConfiguration
    },
    placement?: DatabasePropertyPlacement
  ) => Promise<void>
  onUpdateFormula: UpdateFormulaProperty
  onUpdateButton: (propertyId: string, config: DatabaseButtonConfig, expected?: DatabaseButtonConfig) => Promise<void>
  onChangeAggregation: (propertyId: string, next: string, expected: string) => Promise<void>
}

function CalculationFooter({ property, current, rows, schema, relatedRowsById, relatedCollectionsById, onChangeAggregation, frozen }: {
  property: PropertySchema
  current: string
  schema: CollectionRecord['schema']
  frozen?: FrozenColumn
  relatedCollectionsById?: Record<string, CollectionRecord>
} & Pick<TableViewProps, 'rows' | 'relatedRowsById' | 'onChangeAggregation'>) {
  const result = useMemo(() => current === 'none' ? '' :
    computeColumnAggregation(rows, property.id, current, schema, relatedRowsById, relatedCollectionsById),
  [rows, property.id, current, schema, relatedRowsById, relatedCollectionsById])
  return (
    <td {...frozenCellProps(frozen)} data-calculate-property={property.id} className="group/calc px-1 py-1">
      <CalculateMenu variant="footer" property={property} current={current}
        result={current !== 'none' && <span data-calculate-value>{result}</span>}
        onApply={(next, expected) => onChangeAggregation(property.id, next, expected)} />
    </td>
  )
}

function RowCheckbox({ label, checked, mixed = false, active, disabled = false, onToggle }: {
  label: string
  checked: boolean
  mixed?: boolean
  active: boolean
  disabled?: boolean
  onToggle: (extend: boolean) => void
}) {
  return (
    <label data-row-selector data-active={active || undefined}
      className="absolute right-full top-1/2 flex h-7 w-5 -translate-y-1/2 cursor-pointer items-center justify-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 data-[active]:opacity-100"
      onMouseDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}>
      <input type="checkbox" aria-label={label} checked={checked} disabled={disabled}
        ref={node => { if (node) node.indeterminate = mixed }}
        onChange={e => onToggle(e.nativeEvent instanceof MouseEvent && e.nativeEvent.shiftKey)}
        className="size-3.5 cursor-pointer accent-[var(--accent-blue)]" />
    </label>
  )
}

export function TableView({
  columns,
  collection,
  view,
  rows,
  conditionalColors,
  groups,
  calculationRows,
  toolbarRef,
  properties: allProperties,
  selectedRowIds,
  onSelectRows,
  relatedRowsById,
  availableCollections,
  relationships,
  subItems,
  onUpdateCell,
  onUpdateCells,
  onCreateRow,
  onToggleGroup,
  onMoveToGroup,
  onMoveRow,
  onDeleteRow,
  onDuplicateRows,
  onRecordMenu,
  onDeleteRows,
  onOpenRow,
  onCreateAndSelectOption,
  onEditOption,
  onAddProperty,
  onUpdateFormula,
  onUpdateButton,
  onChangeAggregation
}: TableViewProps) {
  const [addingProp, setAddingProp] = useState<{ trigger: HTMLButtonElement; placement?: DatabasePropertyPlacement }>()
  const [savingProp, setSavingProp] = useState(false)
  const [addError, setAddError] = useState('')
  const addLayer = useDatabaseLayer<HTMLTableCellElement>(Boolean(addingProp), () => closeAddProperty(), () => {
    closeAddProperty(true)
    return true
  })

  function showAddProperty(trigger: HTMLButtonElement, placement?: DatabasePropertyPlacement) {
    setNewPropName('')
    setAddError('')
    setRollupDraft(undefined)
    setFormulaExpr('')
    setAddingProp({ trigger, placement })
  }

  function closeAddProperty(restoreFocus = false) {
    addPanel.current?.hidePopover()
    setAddingProp(undefined)
    if (restoreFocus) addingProp?.trigger.focus({ preventScroll: true })
  }
  const [newPropName, setNewPropName] = useState('')
  const [newPropType, setNewPropType] = useState<PropertyType>('text')
  const [relTargetColId, setRelTargetColId] = useState('')
  const [relDual, setRelDual] = useState(true)
  const [formulaExpr, setFormulaExpr] = useState('')
  const [rollupDraft, setRollupDraft] = useState<RollupConfiguration>()

  const scroller = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLTableElement>(null)
  useStickyTableHeader(grid, toolbarRef)
  const [viewportWidth, setViewportWidth] = useState(0)
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const update = () => setViewportWidth(element.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const [newRowId, setNewRowId] = useState<string>()
  const canMoveRows = !view.query.sorts?.length && rows.length > 1
  const groupByRowId = useMemo(() => new Map(groups?.flatMap(group =>
    group.rows.map(row => [row.id, group] as const))), [groups])
  const destinations = groups?.filter(group => group.initialProperties) ?? []
  function openRowMenu(rowId: string, anchor: HTMLElement, point?: RecordActionTarget['point']) {
    const focus = document.activeElement
    const restore = focus instanceof HTMLElement && anchor.closest('tr')?.contains(focus) ? focus : anchor
    onRecordMenu({ rowId, anchor, restore, point,
      onAddSubItem: subItems && (async () => {
        const id = await subItems.onAdd(rowId, groupByRowId.get(rowId)?.initialProperties)
        if (subItems.openNewRecord) onOpenRow(id)
        else focusNewRow(id)
      })
    })
  }
  const movingRow = useRef<string | null>(null)
  const [drop, setDrop] = useState<{ id: string; side: 'before' | 'after' }>()
  const [dropGroup, setDropGroup] = useState<string>()
  function dropSide(element: HTMLTableRowElement, pointerY: number) {
    const bounds = element.getBoundingClientRect()
    return pointerY < bounds.top + bounds.height / 2 ? 'before' : 'after'
  }
  function endRowDrag() {
    movingRow.current = null
    setDrop(undefined)
    setDropGroup(undefined)
  }
  const dragStart = useRef<{ row: string; column: string; x: number; y: number } | null>(null)
  const dragging = useRef(false)
  const addPanel = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => {
    const panel = addPanel.current
    if (!addingProp || !panel) return
    const { trigger, placement } = addingProp
    panel.showPopover()
    const position = () => {
      const rect = trigger.getBoundingClientRect()
      const left = placement?.side === 'before' ? rect.left : rect.right - panel.offsetWidth
      panel.style.left = Math.max(6, Math.min(left, innerWidth - panel.offsetWidth - 6)) + 'px'
      const top = rect.bottom + panel.offsetHeight <= innerHeight - 6 ? rect.bottom + 4 : rect.top - panel.offsetHeight - 4
      panel.style.top = Math.max(6, Math.min(top, innerHeight - panel.offsetHeight - 6)) + 'px'
    }
    position()
    panel.querySelector('input')?.focus()
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    observer.observe(trigger)
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
      panel.hidePopover()
    }
  }, [addingProp])
  const [resize, setResize] = useState<{ id: string; width: number }>()
  const layout = getViewPropertyLayout(collection.schema, view)
  const wrapped = new Set(layout.filter(column => column.wrap).map(column => column.property))
  const propsById = new Map(allProperties.map(p => [p.id, p]))
  const ordered = layout.flatMap(({ property }) => propsById.get(property) ?? [])
  const hiddenIds = new Set(layout.filter(column => !column.visible).map(column => column.property))
  const hidden = ordered.filter(p => hiddenIds.has(p.id))
  const properties = ordered.filter(p => !hiddenIds.has(p.id))
  const widths = properties.map(p => resize?.id === p.id ? resize.width :
    Math.max(64, layout.find(c => c.property === p.id)?.width ?? (p.type === 'title' ? 240 : 150)))
  const freezeIndex = ordered.findIndex(property => property.id === view.format.frozen_through)
  const requested = new Set(ordered.slice(0, freezeIndex + 1).map(property => property.id))
  const freezeBoundary = view.format.frozen_through && requested.size
    ? properties.findLast(property => requested.has(property.id))?.id ?? properties[0]?.id
    : undefined
  const frozen: FrozenColumn[] = []
  let left = ROW_GUTTER
  for (const [index, property] of properties.entries()) {
    // Leave space for the remaining columns when a sidebar or drawer narrows the table.
    if (!requested.has(property.id) || left + widths[index] > viewportWidth - MIN_SCROLLABLE_WIDTH) break
    frozen.push({ left, edge: false })
    left += widths[index]
  }
  if (frozen.length) frozen[frozen.length - 1].edge = true

  function focusCell(cell?: HTMLTableCellElement) {
    if (!cell) return
    cell.focus({ preventScroll: true })
    revealTableCell(cell)
  }

  function cellAt(row: number, column: number) {
    return grid.current?.tBodies[0].querySelector<HTMLTableRowElement>(`tr[data-table-row-index="${row}"]`)?.cells[column]
  }

  type Position = { row: string; column: string }
  const [selection, setSelection] = useState<{ anchor: Position; end: Position }>()
  const selectedRows = new Set(selectedRowIds)
  const rowAnchor = useRef<string | undefined>(undefined)
  function toggleRow(index: number, extend: boolean) {
    const id = rows[index].id
    const start = extend && selectedRows.size ? rows.findIndex(row => row.id === rowAnchor.current) : -1
    const range = start < 0 ? [rows[index]] : rows.slice(Math.min(start, index), Math.max(start, index) + 1)
    const next = new Set(selectedRows)
    for (const row of range) {
      if (selectedRows.has(id)) next.delete(row.id)
      else next.add(row.id)
    }
    if (start < 0) rowAnchor.current = id
    setSelection(undefined)
    onSelectRows([...next])
  }
  const coordinates = (position?: Position) => {
    if (!position) return undefined
    const r = rows.findIndex(row => row.id === position.row)
    const c = properties.findIndex(property => property.id === position.column)
    return r >= 0 && c >= 0 ? { r, c } : undefined
  }
  const anchor = coordinates(selection?.anchor)
  const end = coordinates(selection?.end)
  // Reconcile before committing DOM or event handlers. Restoring a filter or
  // unhiding a column must not resurrect an invalidated range.
  if (selection && (!anchor || !end)) {
    const survivor = anchor ? selection.anchor : end ? selection.end : undefined
    setSelection(survivor && { anchor: survivor, end: survivor })
  }
  const range = anchor && end ? {
    top: Math.min(anchor.r, end.r), bottom: Math.max(anchor.r, end.r),
    left: Math.min(anchor.c, end.c), right: Math.max(anchor.c, end.c)
  } : undefined
  const selected = (r: number, c: number) => !!range && inGridArea(range, r, c)
  const rowIds = useMemo(() => rows.map(row => row.id), [rows])
  const rowIndex = useMemo(() => new Map(rowIds.map((id, index) => [id, index])), [rowIds])
  const bodyEntries: ({ group: TableGroup } | { row: BlockRecord; index: number })[] = groups
    ? groups.flatMap(group => [{ group }, ...(group.collapsed ? [] : group.rows.map(row => ({ row, index: rowIndex.get(row.id)! })))])
    : rows.map((row, index) => ({ row, index }))
  const fillDrag = useTableDragFill(scroller, rowIds, JSON.stringify(properties.map(property => property.id)), commitDragFill)
  function rangeForCell(target: EventTarget) {
    if (!(target instanceof HTMLTableCellElement)) return undefined
    const { rowId, propertyId } = target.dataset
    if (!rowId || !propertyId) return undefined
    const point = coordinates({ row: rowId, column: propertyId })
    return point && selected(point.r, point.c) ? range : undefined
  }
  const select = (r: number, c: number, extend: boolean, origin?: Position) => {
    if (newRowId) setNewRowId(undefined)
    if (selectedRowIds.length) {
      onSelectRows([])
      rowAnchor.current = undefined
    }
    const target = { row: rows[r].id, column: properties[c].id }
    setSelection({ anchor: extend ? selection?.anchor ?? origin ?? target : target, end: target })
  }
  function cellValue(row: BlockRecord, property: PropertySchema) {
    return getRowPropertyRawValue(row, property.id, collection.schema, relatedRowsById, undefined, relationships?.collections)
  }
  function cellLabel(row: BlockRecord, property: PropertySchema) {
    const raw = cellValue(row, property)
    return property.type === 'files' ? readDatabaseAttachments(raw)
      .map(source => relationships?.attachments?.metadata?.[source]?.name ?? attachmentDisplayName(source)).join(', ') :
      gridCellText(property, raw)
  }
  function copyCells(data: DataTransfer, source: BlockRecord[], columns: PropertySchema[]) {
    writeGridClipboard(data, source.map(row => columns.map(property => gridClipboardCell(property,
      property.type === 'title' ? row.properties.title : cellValue(row, property), relatedRowsById))))
  }
  function pasteCells(matrix: GridClipboardCell[][], { top, left, bottom, right }: GridArea) {
    const fill = matrix.length === 1 && matrix[0].length === 1
    const height = fill ? bottom - top + 1 : matrix.length
    const changes: DatabaseCellChange[] = []
    const createRowIds: string[] = []
    for (let dy = 0; dy < height; dy++) {
      const rowId = rows[top + dy]?.id ?? crypto.randomUUID()
      const startCount = changes.length
      const line = matrix[fill ? 0 : dy]
      const width = fill ? right - left + 1 : line.length
      for (let dx = 0; dx < width && left + dx < properties.length; dx++) {
        const property = properties[left + dx]
        const value = parsePastedCell(property, line[fill ? 0 : dx], relatedRowsById)
        if (value !== undefined) changes.push({ rowId, propertyId: property.id, value })
      }
      if (!rows[top + dy] && changes.length > startCount) createRowIds.push(rowId)
    }
    if (changes.length) void onUpdateCells(changes, createRowIds, { createMissingSelectOptions: true })
  }

  function applyFill(fill: GridFill) {
    const changes = gridFillChanges(fill, rows, properties, collection.schema, relatedRowsById, relationships?.collections)
    if (changes.length) void onUpdateCells(changes)
  }
  function commitDragFill(fill: GridFill) {
    const { source, area } = fill
    const up = area.top < source.top
    const leftward = area.left < source.left
    const firstRow = up ? area.bottom : area.top
    const lastRow = up ? area.top : area.bottom
    const firstColumn = leftward ? area.right : area.left
    const lastColumn = leftward ? area.left : area.right
    focusCell(cellAt(lastRow, lastColumn))
    setSelection({ anchor: { row: rows[firstRow].id, column: properties[firstColumn].id },
      end: { row: rows[lastRow].id, column: properties[lastColumn].id } })
    applyFill(fill)
  }
  function navigate(e: KeyboardEvent<HTMLTableCellElement>, r: number, c: number) {
    const lastRow = rows.length - 1, lastColumn = properties.length - 1
    const jump = e.metaKey || e.ctrlKey
    let nextRow = r, nextColumn = c
    switch (e.key) {
      case 'd':
      case 'r': {
        if (!jump || e.altKey || e.shiftKey || !range || !selected(r, c) ||
            (range.top === range.bottom && range.left === range.right)) return false
        const down = e.key === 'd'
        applyFill({ area: range, axis: down ? 'rows' : 'columns',
          source: down ? { ...range, bottom: range.top } : { ...range, right: range.left } })
        return true
      }
      case 'ArrowDown': nextRow = jump ? lastRow : r + 1; break
      case 'ArrowUp': nextRow = jump ? 0 : r - 1; break
      case 'ArrowRight': nextColumn = jump ? lastColumn : c + 1; break
      case 'ArrowLeft': nextColumn = jump ? 0 : c - 1; break
      case 'Home': nextColumn = 0; if (jump) nextRow = 0; break
      case 'End': nextColumn = lastColumn; if (jump) nextRow = lastRow; break
      case 'Enter': nextRow += e.shiftKey ? -1 : 1; break
      case 'Tab': {
        const flat = r * properties.length + c + (e.shiftKey ? -1 : 1)
        if (flat < 0 || flat >= rows.length * properties.length) return false
        nextRow = Math.floor(flat / properties.length)
        nextColumn = flat % properties.length
        break
      }
      case 'a':
        if (!jump || !rows.length || !properties.length) return false
        focusCell(cellAt(lastRow, lastColumn))
        setSelection({ anchor: {row: rows[0].id, column: properties[0].id},
          end: {row: rows[lastRow].id, column: properties[lastColumn].id} })
        return true
      case 'Escape': select(r, c, false); return true
      case 'Backspace':
      case 'Delete':
        const changes: DatabaseCellChange[] = []
        if (!range || !selected(r, c)) return true
        rows.forEach((row, ri) => properties.forEach((p, ci) => {
          if (!selected(ri, ci)) return
          if (['formula','rollup','created_time','last_edited_time','unique_id','button'].includes(p.type)) return
          changes.push({ rowId: row.id, propertyId: p.id, value: p.type === 'checkbox' ? false :
            ['relation','multi_select','files'].includes(p.type) ? [] : p.type === 'title' ? '' : null })
        }))
        if (changes.length) void onUpdateCells(changes)
        return true
      default: return false
    }
    nextRow = Math.max(0, Math.min(lastRow, nextRow))
    nextColumn = Math.max(0, Math.min(lastColumn, nextColumn))
    const cell = cellAt(nextRow, nextColumn)
    focusCell(cell)
    select(nextRow, nextColumn, e.shiftKey && !['Tab','Enter'].includes(e.key), { row: rows[r].id, column: properties[c].id })
    return true
  }
  const formulaDiagnostic = addingProp && newPropType === 'formula' ? validateFormula(formulaExpr, collection.schema, undefined, relationships?.collections) : undefined
  const rollupChoices = getRollupFieldChoices(collection.schema, relationships?.collections ?? {}, rollupDraft)
  const aggregations = view.query.aggregations
  const currentCalculation = (id: string) =>
    aggregations && Object.hasOwn(aggregations, id) ? aggregations[id] || 'none' : 'none'

  async function createRow(group?: TableGroup) {
    if (group?.collapsed && !await onToggleGroup(group.key, false)) return
    const rowId = await onCreateRow(group?.initialProperties)
    if (!rowId) return
    focusNewRow(rowId)
  }

  function focusNewRow(rowId: string) {
    setNewRowId(rowId)
    const title = properties.find(property => property.type === 'title')
    if (title) setSelection({ anchor: { row: rowId, column: title.id }, end: { row: rowId, column: title.id } })
  }

  return (
    <div ref={scroller} data-table-scroll className="topia-scroller -ml-10 overflow-x-auto pl-10"
      style={{ scrollPaddingLeft: frozen.length ? left : undefined }}>
      <table ref={grid} role="grid" aria-label={collection.name} aria-multiselectable="true"
        style={{ width: widths.reduce((sum, width) => sum + width, ROW_GUTTER) }}
        onKeyDown={e => {
          const target = e.target as HTMLElement
          if (target.closest('[data-calculate-trigger], [data-db-popup="calculate"]')) {
            // An inline database shares the page editor's block shortcuts.
            const mod = e.metaKey || e.ctrlKey
            const key = e.key.toLowerCase()
            const blockShortcut = mod && (['a', 'd', '/'].includes(key) ||
              (e.shiftKey && ['p', 'arrowup', 'arrowdown'].includes(key)) ||
              (e.altKey && e.code.startsWith('Digit')))
            if (blockShortcut || ['Escape', 'Delete', 'Backspace'].includes(e.key)) {
              e.preventDefault()
              e.stopPropagation()
            }
            return
          }
          const row = target.closest<HTMLElement>('tr[data-table-row-id]')
          if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && row?.dataset.tableRowId &&
              !target.closest('[data-editing="true"]')) {
            e.preventDefault()
            e.stopPropagation()
            openRowMenu(row.dataset.tableRowId, target)
            return
          }
          if (!target.closest('[data-row-selector]')) return
          if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'd' && selectedRowIds.length) {
            e.preventDefault()
            e.stopPropagation()
            void onDuplicateRows(selectedRowIds).catch(() => {})
            return
          }
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault()
            e.stopPropagation()
            rowAnchor.current = undefined
            onSelectRows(rows.map(row => row.id))
          } else if (selectedRowIds.length && ['Delete', 'Backspace', 'Escape'].includes(e.key)) {
            e.preventDefault()
            e.stopPropagation()
            rowAnchor.current = undefined
            if (e.key === 'Escape') onSelectRows([])
            else onDeleteRows(selectedRowIds)
          }
        }}
        onPointerDownCapture={e => {
          dragging.current = false
          dragStart.current = null
          const target = e.target as HTMLElement
          if (target.closest('[data-table-fill-handle]') && range) {
            fillDrag.begin(e, range)
            return
          }
          if (target.closest('[data-row-selector]')) return
          const cell = target.closest<HTMLTableCellElement>('td[data-property-id]')
          if (!cell || e.button !== 0 || e.shiftKey || target.closest('button, a, input, textarea, [contenteditable=true]')) return
          dragStart.current = { row: cell.dataset.rowId!, column: cell.dataset.propertyId!, x: e.clientX, y: e.clientY }
        }}
        onPointerMove={e => {
          if (fillDrag.move(e)) return
          const start = dragStart.current
          if (!start || !(e.buttons & 1)) return
          const cell = (e.target as HTMLElement).closest<HTMLTableCellElement>('td[data-property-id]')
          if (!cell || (!dragging.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4)) return
          const target = { row: cell.dataset.rowId!, column: cell.dataset.propertyId! }
          if (target.row === start.row && target.column === start.column && !dragging.current) return
          if (!coordinates(start)) { dragStart.current = null; return }
          dragging.current = true
          cell.focus({preventScroll: true})
          setSelection({anchor: {row: start.row, column: start.column}, end: target})
        }}
        onClickCapture={e => {
          if (dragging.current) { e.preventDefault(); e.stopPropagation(); dragging.current = false }
        }}
        onPointerUp={e => { dragStart.current = null; fillDrag.finish(e) }}
        onPointerCancel={fillDrag.cancel}
        onLostPointerCapture={fillDrag.cancel}
        onPaste={e => {
          if (!(e.target instanceof HTMLElement)) return
          const atFooter = e.target.closest('[data-add-table-row]') !== null
          const atPicker = e.target.matches('input[role="combobox"]') &&
            e.target.closest('[data-db-popup="select"], [data-db-popup="multi_select"], [data-db-popup="status"]') !== null
          const cell = atPicker ? e.target.closest<HTMLTableCellElement>('td[role="gridcell"]') :
            e.target instanceof HTMLTableCellElement && e.target.matches('[role="gridcell"]') ? e.target : null
          if (!atFooter && !cell) return
          const matrix = readGridClipboard(e.clipboardData)
          if (!matrix?.length) return
          // A single value is a normal paste into the picker's search input.
          if (atPicker && matrix.length <= 1 && (matrix[0]?.length ?? 0) <= 1) return
          e.preventDefault()
          e.stopPropagation()
          const destination = atFooter ? { top: rows.length, bottom: rows.length, left: 0, right: 0 } :
            cell && rangeForCell(cell)
          if (!destination) return
          if (atPicker) cell?.focus({ preventScroll: true })
          pasteCells(matrix, destination)
        }}
        onCopy={e => {
          if (!(e.target instanceof HTMLElement)) return
          if (e.target.closest('[data-row-selector]') && selectedRows.size) {
            e.preventDefault()
            e.stopPropagation()
            copyCells(e.clipboardData, rows.filter(row => selectedRows.has(row.id)), properties)
            return
          }
          if (!(e.target instanceof HTMLTableCellElement && e.target.matches('[role="gridcell"]'))) return
          e.preventDefault()
          e.stopPropagation()
          const source = rangeForCell(e.target)
          if (!source) return
          const columns = properties.slice(source.left, source.right + 1)
          copyCells(e.clipboardData, rows.slice(source.top, source.bottom + 1), columns)
        }}
        className="table-fixed border-collapse text-left text-[14px]">
        <colgroup>{properties.map((p,i) => <col key={p.id} style={{width: widths[i]}} />)}<col style={{width: 40}} /></colgroup>
        <thead data-sticky-table-header>
          <tr className="group border-b border-[var(--border-subtle)] text-[13px] font-normal text-[var(--text-secondary)]">
            {properties.map((prop, i) => <TableColumnHeader key={prop.id} property={prop} width={widths[i]} wrap={wrapped.has(prop.id)}
              frozen={frozen[i]} freezeBoundary={freezeBoundary === prop.id}
              rowSelector={i === 0 && <RowCheckbox label="Select all rows" checked={rows.length > 0 && selectedRows.size === rows.length}
                mixed={selectedRows.size > 0 && selectedRows.size < rows.length} active={selectedRows.size > 0} disabled={!rows.length}
                onToggle={() => {
                  setSelection(undefined)
                  rowAnchor.current = undefined
                  onSelectRows(selectedRows.size === rows.length ? [] : rows.map(row => row.id))
                }} />}
              calculation={{ current: currentCalculation(prop.id),
                onChange: (next, expected) => onChangeAggregation(prop.id, next, expected) }}
              propertyEditor={prop.type === 'formula' ? { kind: 'formula', render: onClose => <FormulaEditor
                expression={prop.formula?.expression ?? ''} schema={collection.schema} propertyId={prop.id}
                row={rows[0]} relatedRowsById={relatedRowsById} relatedCollectionsById={relationships?.collections}
                onSave={(expression, expected) => onUpdateFormula(prop.id, expression, expected)} onClose={onClose} /> } :
                prop.type === 'button' ? { kind: 'buttonConfig', render: onClose => <DatabaseButtonEditor property={prop} collection={collection}
                  available={availableCollections ?? []} onSave={(config, expected) => onUpdateButton(prop.id, config, expected)} onClose={onClose} /> } : undefined}
              previous={properties[i-1]?.id} next={properties[i+1]?.id} actions={columns}
              insertProperty={(side, trigger) => showAddProperty(trigger, { viewId: view.id, anchorId: prop.id, side })}
              previewWidth={width => setResize(width === undefined ? undefined : {id: prop.id, width})} />)}
            <th ref={addLayer} className="relative w-10 px-2 py-1 text-center">
              <button
                type="button"
                data-layer-trigger title="新增属性列"
                aria-expanded={Boolean(addingProp && !addingProp.placement)}
                aria-haspopup="dialog"
                onClick={event => {
                  if (addingProp?.trigger === event.currentTarget) closeAddProperty()
                  else showAddProperty(event.currentTarget)
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus size={14} />
              </button>

              {addingProp && (
                <form ref={addPanel} popover="manual" data-db-popup="addProperty"
                  role="dialog" aria-label="New property"
                  onSubmit={async e => {
                    e.preventDefault()
                    const name = newPropName.trim()
                    if (!name || savingProp || formulaDiagnostic || (newPropType === 'rollup' && !rollupChoices.configuration)) return
                    const form = e.currentTarget
                    setSavingProp(true)
                    setAddError('')
                    try {
                      await onAddProperty(name, newPropType, {
                        targetCollectionId: relTargetColId || availableCollections?.[0]?.id || collection.id,
                        dualProperty: relDual,
                        formulaExpression: formulaExpr,
                        rollup: rollupChoices.configuration
                      }, addingProp.placement)
                      if (form === addPanel.current) closeAddProperty(true)
                    } catch (error) {
                      if (form === addPanel.current) setAddError(error instanceof Error ? error.message : String(error))
                    } finally {
                      setSavingProp(false)
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  style={{ width: newPropType === 'formula' ? 440 : 250 }}
                  className="fixed inset-auto m-0 max-h-[calc(100dvh-12px)] max-w-[calc(100vw-12px)] overflow-y-auto space-y-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 text-left shadow-xl"
                >
                  {!addingProp.placement && hidden.map(p => <button key={p.id} type="button" className="block w-full rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
                    onClick={() => { columns.visibility(p.id, true); closeAddProperty(true) }}>Show {p.name}</button>)}
                  <div className="text-[11px] font-semibold text-[var(--text-muted)]">New Property</div>
                  <input
                    type="text"
                    value={newPropName}
                    aria-label="Property name"
                    onKeyDown={event => {
                      if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
                    }}
                    onChange={(e) => setNewPropName(e.target.value)}
                    placeholder="Property name..."
                    autoFocus
                    className="selectable-text w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[12px] text-[var(--text-primary)] focus:outline-none"
                  />
                  <select
                    value={newPropType}
                    aria-label="Property type"
                    onChange={(e) => setNewPropType(e.target.value as PropertyType)}
                    className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[12px] text-[var(--text-primary)] focus:outline-none"
                  >
                    {NEW_PROP_TYPES.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label}
                      </option>
                    ))}
                  </select>

                  {newPropType === 'relation' && (
                    <div className="space-y-1.5 rounded bg-[var(--bg-sidebar)] p-2 text-[11.5px]">
                      <select
                        value={relTargetColId || availableCollections?.[0]?.id || collection.id}
                        onChange={(e) => setRelTargetColId(e.target.value)}
                        className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-1"
                      >
                        {(availableCollections ?? [collection]).map((c) => (
                          <option key={c.id} value={c.id}>
                            Target: {c.name}
                          </option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={relDual}
                          onChange={(e) => setRelDual(e.target.checked)}
                        />
                        <span>双向关联 (Show on target DB)</span>
                      </label>
                    </div>
                  )}

                  {newPropType === 'rollup' && <RollupFields choices={rollupChoices} onChange={setRollupDraft} />}

                  {newPropType === 'formula' && <FormulaFields expression={formulaExpr} schema={collection.schema}
                    row={rows[0]} relatedRowsById={relatedRowsById} relatedCollectionsById={relationships?.collections} diagnostic={formulaDiagnostic}
                    onChange={setFormulaExpr} readOnly={savingProp} />}

                  {addError && <p role="alert" className="text-[12px] text-[var(--accent-red)]">{addError}</p>}
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => closeAddProperty(true)}
                      className="rounded px-2 py-1 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingProp || !newPropName.trim() || Boolean(formulaDiagnostic) || (newPropType === 'rollup' && !rollupChoices.configuration)}
                      className="rounded bg-[var(--accent-blue)] disabled:opacity-50 px-2.5 py-1 text-[11.5px] font-medium text-white"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-[var(--border-subtle)]">
          {bodyEntries.map(entry => {
            if ('group' in entry) {
              const { group } = entry
              const receive = () => movingRow.current && group.initialProperties && groupByRowId.get(movingRow.current) !== group
              return <TableGroupRow key={group.key} group={group} columnCount={properties.length + 1}
                onToggle={() => { void onToggleGroup(group.key, !group.collapsed) }} onCreate={() => { void createRow(group) }}
                dropTarget={dropGroup === group.key}
                onDragOver={event => {
                  if (!receive()) return
                  event.preventDefault()
                  event.stopPropagation()
                  event.dataTransfer.dropEffect = 'move'
                  setDrop(undefined)
                  setDropGroup(group.key)
                }}
                onDragLeave={event => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropGroup(undefined)
                }}
                onDrop={event => {
                  if (!receive()) return
                  event.preventDefault()
                  event.stopPropagation()
                  const source = rows.find(row => row.id === movingRow.current)
                  endRowDrag()
                  if (source) onMoveToGroup(source, group)
                }} />
            }
            const { row, index: r } = entry
            const group = groupByRowId.get(row.id)
            const branch = subItems?.rows.get(row.id)
            const colors = conditionalColors?.get(row.id)
            const sameParent = (other: BlockRecord | undefined) => other && (!subItems || !branch ||
              subItemParentId(other, subItems.config) === subItemParentId(row, subItems.config))
            const canReorder = canMoveRows && (!group || group.rows.length > 1)
            const canRegroup = group && destinations.some(destination => destination !== group)
            return <tr
              key={row.id}
              data-table-row-id={row.id} data-record-navigation-id={row.id}
              data-table-row-index={r}
              data-sub-item-depth={branch?.depth}
              onContextMenu={event => {
                if (!(event.target instanceof Element) ||
                    event.target.closest('input, textarea, select, [contenteditable="true"], [data-db-popup]')) return
                const anchor = event.target.closest<HTMLElement>('td')
                if (!anchor || anchor.dataset.editing === 'true') return
                event.preventDefault()
                event.stopPropagation()
                openRowMenu(row.id, anchor, { x: event.clientX, y: event.clientY })
              }}
              aria-selected={selectedRows.has(row.id)}
              data-insert={drop?.id === row.id ? drop.side : undefined}
              className="group transition-colors aria-selected:bg-[var(--accent-blue)]/10 hover:bg-[var(--bg-hover)]/60 data-[insert=before]:[&>td]:shadow-[inset_0_2px_var(--accent-blue)] data-[insert=after]:[&>td]:shadow-[inset_0_-2px_var(--accent-blue)]"
              onDragOver={e => {
                if (!canReorder || !movingRow.current || groupByRowId.get(movingRow.current) !== group ||
                    !sameParent(rows.find(item => item.id === movingRow.current))) { setDrop(undefined); return }
                e.preventDefault()
                e.stopPropagation()
                e.dataTransfer.dropEffect = 'move'
                if (row.id === movingRow.current) { setDrop(undefined); return }
                const side = dropSide(e.currentTarget, e.clientY)
                setDrop(previous => previous?.id === row.id && previous.side === side ? previous : {id: row.id, side})
              }}
              onDragLeave={e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(undefined)
              }}
              onDrop={e => {
                const source = movingRow.current
                if (!canReorder || !source || groupByRowId.get(source) !== group || !sameParent(rows.find(item => item.id === source))) return
                e.preventDefault()
                e.stopPropagation()
                endRowDrag()
                if (source !== row.id) onMoveRow(source, row.id, dropSide(e.currentTarget, e.clientY))
              }}
            >
              {properties.map((prop, c) => (
                <TableGridCell key={prop.id} frozen={frozen[c]} wrap={wrapped.has(prop.id)} property={prop} rowId={row.id} value={cellLabel(row, prop)} autoEdit={newRowId === row.id && prop.type === 'title'} current={end ? r === end.r && c === end.c : r === 0 && c === 0}
                  color={colors?.properties?.[prop.id] ?? colors?.record}
                  leading={prop.type === 'title' && branch && subItems && <SubItemToggle row={branch} onToggle={collapsed => subItems.onToggle(row.id, collapsed)} />}
                  rowHandle={c === 0 && <>
                    <RowCheckbox label={'Select row ' + (getRowPropertyRawValue(row, 'title', collection.schema) || 'Untitled')}
                      checked={selectedRows.has(row.id)} active={selectedRows.size > 0} onToggle={extend => toggleRow(r, extend)} />
                    {(canReorder || canRegroup) && (
                    <button type="button" draggable aria-label={'Move row ' + (r + 1)}
                      title={canRegroup ? 'Drag to move to a group' : 'Drag to reorder · ↑ / ↓'}
                      className="absolute right-[calc(100%+1.25rem)] top-1/2 flex h-6 w-5 -translate-y-1/2 cursor-grab items-center justify-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-hover)] active:cursor-grabbing group-hover:opacity-100 focus-visible:opacity-100"
                      onDragStart={e => {
                        e.stopPropagation()
                        movingRow.current = row.id
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('application/x-topia-table-row', row.id)
                        const tr = e.currentTarget.closest('tr')
                        if (tr) e.dataTransfer.setDragImage(tr, 0, tr.clientHeight / 2)
                      }}
                      onDragEnd={endRowDrag}
                      onKeyDown={e => {
                        if (!canReorder || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
                        e.preventDefault()
                        e.stopPropagation()
                        const up = e.key === 'ArrowUp'
                        const candidates = up ? rows.slice(0, r).reverse() : rows.slice(r + 1)
                        const neighbor = candidates.find(candidate => sameParent(candidate) && groupByRowId.get(candidate.id) === group)
                        if (neighbor && groupByRowId.get(neighbor.id) === group) onMoveRow(row.id, neighbor.id, up ? 'before' : 'after')
                      }}><GripVertical size={15} /></button>)}
                  </>}
                  fillHandle={range?.bottom === r && range.right === c}
                  fillPreview={Boolean(fillDrag.preview && !selected(r, c) && inGridArea(fillDrag.preview.area, r, c))}
                  selected={selected(r, c)} onSelect={extend => select(r,c,extend)}
                  onPasteGrid={data => {
                    const matrix = readGridClipboard(data, true)
                    if (!matrix?.length) return false
                    pasteCells(matrix, { top: r, bottom: r, left: c, right: c })
                    return true
                  }}
                  navigate={e => navigate(e,r,c)} onOpen={prop.type === 'title' ? newTab => onOpenRow(row.id, newTab) : undefined}>
                  <PropertyCell
                    row={row}
                    property={prop}
                    showPageIcon={view.format.show_page_icon}
                    schema={collection.schema}
                    relatedRowsById={relatedRowsById}
                    relationships={relationships}
                    onChange={(val) => onUpdateCell(row.id, prop.id, val)}
                    onOpenRelatedRow={onOpenRow}
                    onEditOption={(optionId, edit) => onEditOption(prop.id, optionId, edit)}
                    onCreateAndSelectOption={name => onCreateAndSelectOption(prop.id, row.id, name)}
                    onUpdateFormula={
                      prop.type === 'formula'
                        ? (expression, expected) => onUpdateFormula(prop.id, expression, expected)
                        : undefined
                    }
                  />
                </TableGridCell>
              ))}
              <td className="px-1.5 py-0.5 text-center">
                <button
                  type="button"
                  title="删除记录"
                  onClick={() => onDeleteRow(row.id)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-active)] hover:text-[var(--accent-red)] group-hover:opacity-100"
                >
                  <Trash2 size={12} />
                </button>
              </td>
            </tr>
          })}
        </tbody>

        <tfoot>
          <tr className="border-t border-[var(--border-subtle)]">
            <td colSpan={properties.length + 1} className="p-0">
              <button
                type="button"
                data-add-table-row
                onClick={() => { void createRow() }}
                className="flex w-full items-center gap-1.5 px-3 py-2 text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <span className="sticky left-3 inline-flex items-center gap-1.5"><Plus size={14} />New page</span>
              </button>
            </td>
          </tr>

          {/* Calculate footer row */}
          <tr className="border-t border-[var(--border-subtle)] text-[11.5px] text-[var(--text-muted)]">
            {properties.map((prop, index) => <CalculationFooter key={prop.id} property={prop} frozen={frozen[index]}
              current={currentCalculation(prop.id)} rows={calculationRows} schema={collection.schema}
              relatedRowsById={relatedRowsById} relatedCollectionsById={relationships?.collections} onChangeAggregation={onChangeAggregation} />)}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
