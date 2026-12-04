import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { localToday } from './date-value.js'
import { useDatePreferences } from './date-preferences.js'
import { useDatabaseLayer } from './use-database-layer.js'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from 'react'
import {
  ArrowUpDown,
  ChevronDown,
  Ellipsis,
  Expand,
  Filter,
  Link2,
  Plus,
  Search,
  Table2,
  X
} from 'lucide-react'
import {
  canGroupTableBy,
  canGroupBoardBy,
  getBoardGroupingProperty,
  getBoardSubgroupProperty,
  getDatabaseSubItems,
  getDatabasePeekMode,
  subItemParentId,
  workspaceLink,
  getSubItemDisplay,
  subItemViewKind,
  getDatabaseDependencies,
  getDependencyScheduling,
  getViewPropertyLayout,
  readDatabaseColorRules,
  requestsNewTab,
  resolveDatabaseColors,
  supportsConditionalColors,
  supportsViewPropertyLayout,
  queryDatabaseRows,
  plainTextToRichText,
  type BlockProperties,
  type BlockRecord,
  type CollectionRecord,
  type SubItemViewEdit,
  type CollectionViewRecord,
  type DatabaseBundle,
  type DatabasePeekMode,
  type FilterGroup,
  type DatabasePropertyPlacement,
  type PropertySchema,
  type PropertyType,
  type SortRule,
  type TableGroupingPatch,
  type BoardSettingsEdit,
  type ViewPropertyEdit,
  type RollupConfiguration,
  type ViewType
} from '@topia/core/shared'
import type { DatabaseActions, PropertyRelationships } from './types.js'
import { BoardView } from './views/BoardView.js'
import { BoardSettings } from './components/BoardSettings.js'
import { FilterSummary } from './components/FilterSummary.js'
import { ViewSortEditor } from './components/ViewSortEditor.js'
import { ViewFilterEditor } from './components/ViewFilterEditor.js'
import { DateViewSettings } from './components/DateViewSettings.js'
import { TableGroupSettings } from './components/TableGroupSettings.js'
import type { SubItemViewControls } from './components/SubItemControls.js'
import { indexSubItems, layoutCardSubItems, layoutSubItems, rootSubItems, type SubItemRow } from './views/sub-item-layout.js'
import { DatabaseViewTabMenu } from './components/DatabaseViewTabMenu.js'
import { DatabaseViewList } from './components/DatabaseViewList.js'
import { DatabaseTemplateMenu } from './components/DatabaseTemplateMenu.js'
import { CalendarView } from './views/CalendarView.js'
import { ChartView } from './views/ChartView.js'
import { GalleryView } from './views/GalleryView.js'
import { DatabaseFormView } from './views/DatabaseFormView.js'
import { ListView } from './views/ListView.js'
import type { ColumnActions } from './views/TableColumnHeader.js'
import { TableSelectionActions } from './views/TableSelectionActions.js'
import { DatabaseMoveDialog } from './views/DatabaseMoveDialog.js'
import { RecordActions, type RecordActionTarget } from './views/RecordActions.js'
import { TableView } from './views/TableView.js'
import { TimelineView } from './views/TimelineView.js'
import { groupTableRows, tableGroupMoveValue, type TableGroup } from './views/table-groups.js'
import { verticalScrollPane } from './views/table-scroll.js'
import { useDatabaseViewport, type DatabaseViewport } from './use-database-viewport.js'

import { VIEW_TYPES } from './database-view-types.js'

const VIEW_TAB_MIME = 'application/x-topia-view-tab'

interface ViewTabDrop {
  id: string
  side: 'before' | 'after'
}

function viewTabDrop(event: DragEvent<HTMLDivElement>): ViewTabDrop | undefined {
  const tab = event.target instanceof Element && event.target.closest<HTMLElement>('[data-view-tab]')
  if (!tab || !tab.dataset.viewTab || !event.currentTarget.contains(tab)) return
  const rect = tab.getBoundingClientRect()
  return { id: tab.dataset.viewTab, side: event.clientX < rect.left + rect.width / 2 ? 'before' : 'after' }
}

interface FilterSession {
  key: number
  viewId: string
  original: FilterGroup | null
  initialPropertyId?: string
  initialPath?: number[]
  anchorElement?: HTMLButtonElement
  preview?: FilterGroup | null
}

interface RowSelection {
  viewId: string
  ids: Set<string>
}

function countFilterRules(group?: FilterGroup): number {
  return group?.filters.reduce((count, child) => count + ('filters' in child ? countFilterRules(child) : 1), 0) ?? 0
}

interface DatabaseContainerProps {
  viewBlock: BlockRecord
  refreshSignal?: number
  fullPage?: boolean
  initialViewId?: string
  onSelectView?: (blockId: string, viewId: string) => void
  dateViewAnchors?: Record<string, string>
  onDateViewNavigate?: (viewId: string, day: string) => void
  viewportScope?: string
  viewports?: Map<string, DatabaseViewport>
  pageScroller?: RefObject<HTMLElement | null>
  restoreViewportTop?: boolean
  actions: DatabaseActions
}

function MissingDateProperty({ onAdd }: { onAdd: () => Promise<void> }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function add() {
    setError('')
    setPending(true)
    try {
      await onAdd()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 py-3 text-[13px] text-[var(--text-secondary)]">
      <span>This view needs a date property.</span>
      <button type="button" disabled={pending} onClick={() => void add()}
        className="rounded px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50">
        Add date property
      </button>
      {error && <span role="alert" className="text-[var(--accent-red)]">{error}</span>}
    </div>
  )
}

export function DatabaseContainer(props: DatabaseContainerProps) {
  return <DatabaseView key={props.viewBlock.id} {...props} />
}

function DatabaseView({
  viewBlock, refreshSignal, fullPage = viewBlock.type === 'collection_view_page', initialViewId, onSelectView,
  dateViewAnchors, onDateViewNavigate, viewportScope, viewports, pageScroller, restoreViewportTop = true, actions
}: DatabaseContainerProps) {
  const t = useUiText()
  const { weekStart } = useDatePreferences()
  const collectionId = viewBlock.format.collection_id
  const isLinkedView = Boolean(viewBlock.format.is_linked_view)

  const [bundle, setBundle] = useState<DatabaseBundle | null>(null)
  const [loadError, setLoadError] = useState('')
  const [availableCollections, setAvailableCollections] = useState<CollectionRecord[]>([])
  const [activeViewId, setActiveViewId] = useState(initialViewId ?? '')
  const lastRequestedViewId = useRef(initialViewId)
  const reportedViewId = useRef<string>(undefined)
  const [rowSelection, setRowSelection] = useState<RowSelection | null>(null)
  const recordMenuKey = useRef(0)
  const [recordMenu, setRecordMenu] = useState<RecordActionTarget & { viewId: string; key: number }>()
  const [moveSelection, setMoveSelection] = useState<{ rowIds: string[]; anchor?: HTMLElement }>()
  const selectionAfterDuplicate = useRef<{ previous: RowSelection | null; next: RowSelection; after: number }>(undefined)
  const databaseRoot = useRef<HTMLElement>(null)
  const tableToolbar = useRef<HTMLDivElement>(null)
  const bulkWritePending = useRef(false)
  const tabs = useRef<HTMLDivElement>(null)
  const viewStrip = useRef<HTMLDivElement>(null)
  const tabContents = useRef<HTMLDivElement>(null)
  const [viewsOverflow, setViewsOverflow] = useState(false)
  const [viewListAnchor, setViewListAnchor] = useState<HTMLButtonElement>()
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const dragSource = useRef<string | undefined>(undefined)
  const [draggedView, setDraggedView] = useState<string>()
  const [tabDrop, setTabDrop] = useState<ViewTabDrop>()
  const previousViewOrder = useRef<string[]>([])
  const [viewToFocus, setViewToFocus] = useState<string>()
  const [tabMenu, setTabMenu] = useState<{ viewId: string; anchor: HTMLButtonElement }>()
  const loadSequence = useRef(0)
  const [writeError, setWriteError] = useState('')
  const [viewName, setViewName] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [templateAnchor, setTemplateAnchor] = useState<HTMLButtonElement>()
  const [addViewOpen, setAddViewOpen] = useState(false)
  const [filterSession, setFilterSession] = useState<FilterSession | null>(null)
  const filterKey = useRef(0)
  const filterTrigger = useRef<HTMLButtonElement>(null)
  const sortTrigger = useRef<HTMLButtonElement>(null)
  const sortKey = useRef(0)
  const [sortSession, setSortSession] = useState<{
    key: number; viewId: string; original: SortRule[]; draft: SortRule[]
  } | null>(null)

  const addViewLayer = useDatabaseLayer<HTMLDivElement>(addViewOpen, () => setAddViewOpen(false))

  const loadBundle = useCallback(async () => {
    if (!collectionId) return
    const sequence = ++loadSequence.current
    const previousOrder = previousViewOrder.current
    const result = await Promise.all([
      actions.getDatabaseBundle(collectionId, undefined, viewBlock.id),
      actions.listCollections ? actions.listCollections() : Promise.resolve([])
    ]).catch((cause: unknown) => {
      if (sequence === loadSequence.current) {
        setBundle(null)
        setLoadError(cause instanceof Error ? cause.message : String(cause))
      }
    })
    if (!result) return undefined
    const [data, allCols] = result
    if (sequence !== loadSequence.current) return data
    setAvailableCollections(allCols)
    const duplicate = selectionAfterDuplicate.current
    if (duplicate && sequence > duplicate.after) {
      selectionAfterDuplicate.current = undefined
      if (data?.rows.some(row => duplicate.next.ids.has(row.id))) {
        setRowSelection(current => current === duplicate.previous ? duplicate.next : current)
      }
    }
    if (data) {
      const focused = document.activeElement
      const focusedId = focused instanceof HTMLElement && tabs.current?.contains(focused) ? focused.dataset.viewTab : undefined
      if (focusedId) {
        const index = data.views.findIndex(view => view.id === focusedId)
        if (index >= 0 && index !== previousOrder.indexOf(focusedId)) setViewToFocus(focusedId)
      }
      setBundle(data)
      setLoadError(data.views.length ? '' : 'No database view is available.')
      setActiveViewId(prev => {
        if (data.views.some(view => view.id === prev)) return prev
        const oldIndex = previousOrder.indexOf(prev)
        return data.views[Math.max(0, Math.min(oldIndex - 1, data.views.length - 1))]?.id ?? ''
      })
    } else {
      setBundle(null)
      setLoadError(isLinkedView ? 'The source database is unavailable.' : 'This database is unavailable.')
    }
    return data
  }, [actions, collectionId, isLinkedView, viewBlock.id])

  useEffect(() => {
    void loadBundle()
    return () => { loadSequence.current++ }
  }, [loadBundle, refreshSignal])

  useLayoutEffect(() => {
    if (lastRequestedViewId.current === initialViewId) return
    if (initialViewId && !bundle?.views.some(view => view.id === initialViewId)) return
    lastRequestedViewId.current = initialViewId
    if (!initialViewId || initialViewId === activeViewId) return
    setActiveViewId(initialViewId)
    selectionAfterDuplicate.current = undefined
    setRowSelection(null)
    setFilterSession(null)
    setSortSession(null)
    setViewListAnchor(undefined)
    setTabMenu(undefined)
  }, [initialViewId, activeViewId, bundle])

  useLayoutEffect(() => {
    previousViewOrder.current = bundle?.views.map(view => view.id) ?? []
  }, [bundle])

  const tabMenuView = bundle?.views.find(view => view.id === tabMenu?.viewId)
  useLayoutEffect(() => {
    if (!viewToFocus || tabMenuView || viewListAnchor) return
    const tab = tabs.current?.querySelector<HTMLButtonElement>('[data-view-tab="' + CSS.escape(viewToFocus) + '"]')
    if (!tab) return
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    tab.focus({ preventScroll: true })
    setViewToFocus(undefined)
  }, [bundle, tabMenuView, viewToFocus, viewListAnchor])

  const activeView: CollectionViewRecord | undefined = useMemo(
    () => bundle?.views.find((v) => v.id === activeViewId) ?? bundle?.views[0],
    [bundle, activeViewId]
  )

  const selectedViewId = activeView?.id
  useEffect(() => {
    if (!selectedViewId || reportedViewId.current === selectedViewId) return
    // A valid parent request may be applied by the next render. Reporting the
    // previous selection during that render can overwrite the request.
    if (initialViewId !== selectedViewId && bundle?.views.some(view => view.id === initialViewId)) return
    reportedViewId.current = selectedViewId
    onSelectView?.(viewBlock.id, selectedViewId)
  }, [bundle, initialViewId, onSelectView, selectedViewId, viewBlock.id])

  const showViews = selectedViewId !== undefined
  useLayoutEffect(() => {
    const strip = viewStrip.current
    const contents = tabContents.current
    if (!showViews || !strip || !contents) return
    const measure = () => setViewsOverflow(contents.offsetWidth > strip.clientWidth + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(strip)
    observer.observe(contents)
    return () => observer.disconnect()
  }, [showViews])

  useLayoutEffect(() => {
    if (viewsOverflow || !viewListAnchor) return
    setViewListAnchor(undefined)
    setViewToFocus(selectedViewId)
  }, [viewsOverflow, viewListAnchor, selectedViewId])

  const properties: PropertySchema[] = useMemo(() => {
    if (!bundle) return []
    const all = Object.values(bundle.collection.schema)
    const titleProp = all.find((p) => p.type === 'title')
    const others = all.filter((p) => p.type !== 'title')
    return titleProp ? [titleProp, ...others] : all
  }, [bundle])

  const boardProperty = activeView?.type === 'board' && bundle
    ? getBoardGroupingProperty(bundle.collection.schema, activeView.query.group_by?.property) : undefined
  const boardSubgroupProperty = activeView?.type === 'board' && bundle
    ? getBoardSubgroupProperty(bundle.collection.schema, activeView.query.sub_group_by?.property, boardProperty?.id) : undefined
  const dateProperties = properties.filter(p => p.type === 'date')
  const dateProperty = dateProperties.find(p => p.id === activeView?.format.date_property) ?? dateProperties[0]
  const viewportKey = viewportScope && activeView
    ? `${viewportScope}:${viewBlock.id}:${activeView.id}:${activeView.type}` : undefined
  const viewportLayout = activeView?.type === 'board' ? JSON.stringify([boardProperty?.id, boardSubgroupProperty?.id]) :
    activeView?.type === 'timeline' ? dateProperty?.id : undefined
  useDatabaseViewport(databaseRoot, pageScroller, viewports, viewportKey, viewportLayout, restoreViewportTop)

  const editor = filterSession?.viewId === activeView?.id ? filterSession : null
  const sessionKey = editor?.key
  const effectiveFilter = editor
    ? (editor.preview === undefined ? editor.original : editor.preview) ?? undefined
    : activeView?.query.filter
  const previewFilter = useCallback((filter: FilterGroup | null) => {
    setFilterSession(current => current && current.key === sessionKey && current.preview !== filter
      ? { ...current, preview: filter } : current)
  }, [sessionKey])
  useEffect(() => {
    if (filterSession && filterSession.viewId !== activeView?.id) setFilterSession(null)
  }, [filterSession, activeView?.id])

  const sortEditor = sortSession?.viewId === activeView?.id ? sortSession : null
  const displayView = useMemo(() => activeView && sortEditor
    ? { ...activeView, query: { ...activeView.query, sorts: sortEditor.draft } }
    : activeView, [activeView, sortEditor])
  useEffect(() => {
    if (sortSession && sortSession.viewId !== activeView?.id) setSortSession(null)
  }, [sortSession, activeView?.id])

  const subItems = bundle && getDatabaseSubItems(bundle.collection)
  const subItemKind = subItemViewKind(activeView?.type)
  const subItemDisplay = subItems?.enabled && displayView ? getSubItemDisplay(displayView) : undefined
  const subItemIndex = useMemo(() => subItems?.enabled && bundle && subItemKind
    ? indexSubItems(bundle.rows, subItems) : undefined, [bundle, subItemKind, subItems])
  const cardSubItems = useMemo(() => subItemDisplay === 'card' && subItemIndex
    ? layoutCardSubItems(subItemIndex) : undefined, [subItemDisplay, subItemIndex])
  const [today, setToday] = useState(localToday)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const now = new Date()
      setToday(localToday(now))
      const midnight = new Date(now)
      midnight.setHours(24, 0, 0, 30)
      timer = setTimeout(refresh, midnight.getTime() - now.getTime())
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  const filteredRows = useMemo(() => {
    if (!bundle || !displayView) return []
    const cards = subItemDisplay === 'card' && subItemIndex
    const candidates = cards ? bundle.rows.filter(row => !cards.parents.has(row.id)) : bundle.rows
    const matched = queryDatabaseRows(
      candidates,
      bundle.collection,
      {
        ...displayView.query,
        filter: effectiveFilter,
        search_query: cards ? undefined : searchQuery
      },
      bundle.relatedRowsById,
      displayView.type === 'table' ? displayView.format.table_order :
        displayView.type === 'gallery' ? displayView.format.gallery_order : undefined,
      bundle.relatedCollectionsById
    )
    if (cards && searchQuery.trim()) {
      const hits = queryDatabaseRows(bundle.rows, bundle.collection, { search_query: searchQuery },
        bundle.relatedRowsById, undefined, bundle.relatedCollectionsById)
      const roots = rootSubItems(hits, cards.parents)
      return matched.filter(row => roots.has(row.id))
    }
    const filter = displayView.format.sub_items_filter
    if (subItemKind !== 'nested' || !subItemIndex || !filter || filter === 'all') return matched
    return matched.filter(row => subItemIndex.parents.has(row.id) === (filter === 'children'))
  }, [bundle, displayView, effectiveFilter, searchQuery, subItemDisplay, subItemIndex, subItemKind, today])

  const grouping = activeView?.type === 'table' || activeView?.type === 'list' ? activeView.query.group_by : undefined
  const groups = useMemo(() => {
    if (!grouping || !bundle) return undefined
    const property = properties.find(item => item.id === grouping.property && canGroupTableBy(item.type))
    if (property) return groupTableRows(grouping, property, bundle.rows, filteredRows, bundle.collection.schema)
  }, [bundle, filteredRows, grouping, properties])
  const nested = subItemDisplay === 'nested'
  const rowLayout = useMemo(() => {
    const details = new Map<string, SubItemRow>()
    if (!nested || !subItems) return { groups, rows: groups?.flatMap(group => group.collapsed ? [] : group.rows) ?? filteredRows, details }
    const collapsed = new Set(searchQuery.trim() ? [] : displayView?.format.sub_items_collapsed)
    if (!groups) return { ...layoutSubItems(filteredRows, subItems, collapsed), groups: undefined }
    const nestedGroups = groups.map(group => {
      if (group.collapsed) return group
      const layout = layoutSubItems(group.rows, subItems, collapsed)
      for (const [id, entry] of layout.details) details.set(id, entry)
      return { ...group, rows: layout.rows }
    })
    return { groups: nestedGroups, rows: nestedGroups.flatMap(group => group.collapsed ? [] : group.rows), details }
  }, [nested, subItems, groups, filteredRows, displayView?.format.sub_items_collapsed, searchQuery])
  const visibleRows = rowLayout.rows
  const colorRules = useMemo(() => readDatabaseColorRules(activeView?.format.conditional_colors), [activeView?.format.conditional_colors])
  const conditionalColors = useMemo(() => {
    if (!bundle || !activeView || !colorRules.length) return undefined
    return resolveDatabaseColors(filteredRows, activeView.type, colorRules, bundle.collection.schema,
      bundle.relatedRowsById, Date.now(), bundle.relatedCollectionsById)
  }, [bundle, activeView?.type, colorRules, filteredRows, today])

  useLayoutEffect(() => {
    const toolbar = tableToolbar.current
    if (!toolbar || activeView?.type !== 'table') return
    if (!editor && !toolbar.contains(document.activeElement)) return
    const pane = verticalScrollPane(toolbar)
    if (pane && toolbar.getBoundingClientRect().top < Math.max(0, pane.getBoundingClientRect().top) - 1) {
      // Filtering a pinned table can shorten it enough to take the active controls above the viewport.
      databaseRoot.current?.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
    }
  }, [activeView?.type, editor, effectiveFilter, grouping, searchOpen, searchQuery])

  const selectedRows = useMemo(() => {
    if (!rowSelection || activeView?.type !== 'table' || activeView.id !== rowSelection.viewId) return []
    return visibleRows.filter(row => rowSelection.ids.has(row.id))
  }, [visibleRows, activeView, rowSelection])
  const selectedRowIds = useMemo(() => selectedRows.map(row => row.id), [selectedRows])

  const hasSelectedRows = selectedRows.length > 0
  useEffect(() => {
    const root = databaseRoot.current
    if (!hasSelectedRows || !root) return
    const clearOutside = (event: PointerEvent) => {
      if (!event.composedPath().includes(root)) setRowSelection(null)
    }
    const doc = root.ownerDocument
    doc.addEventListener('pointerdown', clearOutside, true)
    return () => doc.removeEventListener('pointerdown', clearOutside, true)
  }, [hasSelectedRows])

  // Drop hidden IDs permanently so clearing a filter or undoing a deletion cannot reselect them.
  useEffect(() => {
    if (editor || !rowSelection || selectedRowIds.length === rowSelection.ids.size) return
    setRowSelection(current => {
      if (current !== rowSelection) return current
      return selectedRowIds.length ? { viewId: rowSelection.viewId, ids: new Set(selectedRowIds) } : null
    })
  }, [editor, rowSelection, selectedRowIds])

  if (!bundle || !activeView || !displayView) {
    return (
      <div className="my-3 rounded-lg border border-[var(--border-subtle)] p-4 text-[13px] text-[var(--text-muted)]">
        <span role="status">{loadError || (collectionId ? 'Loading database…' : 'This database is unavailable.')}</span>
        {loadError && <button type="button" onClick={() => { void loadBundle() }}
          className="ml-2 rounded px-1.5 py-0.5 text-[var(--accent-blue)] hover:bg-[var(--bg-hover)]">Retry</button>}
      </div>
    )
  }

  const { collection } = bundle
  const responsesView = activeView.type === 'form' ?
    bundle.views.find(view => view.type === 'table' && view.name === 'Responses') ??
      bundle.views.find(view => view.type === 'table') : undefined
  const dependencies = getDatabaseDependencies(collection)
  const dependencyScheduling = getDependencyScheduling(collection, dependencies)
  const setRelationLink: DatabaseActions['setRelationLink'] = async (rowId, propertyId, targetId, linked) => {
    const updated = await actions.setRelationLink(rowId, propertyId, targetId, linked)
    void loadBundle()
    return updated
  }
  const relationships: PropertyRelationships = {
    collections: bundle.relatedCollectionsById ?? {},
    attachments: { ...actions.attachmentActions, metadata: bundle.attachmentsBySource,
      save: async (...args) => {
        const next = await actions.attachmentActions.save(...args)
        await loadBundle()
        return next
      }
    },
    setLink: setRelationLink,
    updateRollup: async (propertyId, configuration, expected) => {
      await actions.updateRollup(collection.id, propertyId, configuration, expected)
      await loadBundle()
    },
    runButton: async (rowId, propertyId, expected, confirmed) => {
      const opened = await actions.runDatabaseButton(collection.id, rowId, propertyId, expected, confirmed)
      await loadBundle()
      if (opened) actions.onOpenRow(opened, 'full')
    }
  }
  const copyViewLink = actions.copyViewLink
  const openRecordIn = (rowId: string, mode: DatabasePeekMode, newTab?: boolean) => {
    const root = databaseRoot.current
    actions.onOpenRow(rowId, mode, newTab, root ? { root, viewId: activeView.id } : undefined)
  }
  const openRecord = (rowId: string, newTab?: boolean) => openRecordIn(rowId, getDatabasePeekMode(activeView), newTab)
  const activeRecordMenu = recordMenu?.viewId === activeView.id && recordMenu.anchor.isConnected ? recordMenu : undefined
  const actionRow = activeRecordMenu && bundle.rows.find(row => row.id === activeRecordMenu.rowId)
  const actionIds = actionRow && activeView.type === 'table' && selectedRowIds.includes(actionRow.id) ? selectedRowIds :
    actionRow ? [actionRow.id] : []
  const openRecordMenu = (target: RecordActionTarget) => setRecordMenu({ ...target, viewId: activeView.id, key: ++recordMenuKey.current })
  async function saveRecordValue(rowId: string, propertyId: string, value: unknown, expected: unknown) {
    setWriteError('')
    try {
      await actions.updateRowProperties(collection.id, [{ rowId, propertyId, value, expected }])
      await loadBundle()
    } catch (cause) {
      setWriteError(cause instanceof Error ? cause.message : String(cause))
      throw cause
    }
  }

  function cardRecordTarget(target: EventTarget | null): RecordActionTarget | undefined {
    if (!activeView || !['board', 'gallery', 'list', 'timeline'].includes(activeView.type) || !(target instanceof Element) ||
        target.closest('[data-database-view]') !== databaseRoot.current ||
        target.closest('input, textarea, select, [contenteditable="true"], [data-db-popup]')) return
    const record = target.closest<HTMLElement>('[data-record-navigation-id], [data-timeline-row]')
    const rowId = record?.dataset.recordNavigationId ?? record?.dataset.timelineRow
    if (!record || !rowId) return
    const button = target.closest<HTMLElement>('button')
    const restore = button && record.contains(button) ? button : record.querySelector<HTMLElement>('button') ?? record
    return { rowId, restore, anchor: restore,
      onAddSubItem: subItemControls && (async () => openRecord(await subItemControls.onAdd(rowId))) }
  }
  const openSource = isLinkedView && <button type="button" aria-label="Open source database" title="Open source database"
    onClick={event => actions.onOpenRow(collection.parent_id, 'full', requestsNewTab(event))}
    className="grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
    <Link2 size={15} aria-hidden />
  </button>
  const isDateView = activeView.type === 'calendar' || activeView.type === 'timeline'
  const missingDateProperty = isDateView && !dateProperty
  const ruleCount = countFilterRules(effectiveFilter)
  const savedSorts = activeView.query.sorts ?? []
  const sortCount = displayView.query.sorts?.length ?? 0

  async function updateGrouping(patch: TableGroupingPatch) {
    setWriteError('')
    await actions.updateTableGrouping(activeView!.id, patch)
    await loadBundle()
  }

  async function updateBoardSettings(edit: BoardSettingsEdit) {
    setWriteError('')
    await actions.updateBoardSettings(activeView!.id, edit)
    await loadBundle()
  }

  async function toggleGroup(key: string, collapsed: boolean) {
    try {
      await updateGrouping({ collapse: { key, collapsed } })
      return true
    } catch (cause) {
      setWriteError(cause instanceof Error ? cause.message : String(cause))
      return false
    }
  }

  async function moveRecordToGroup(row: BlockRecord, target: TableGroup) {
    const property = properties.find(item => item.id === grouping?.property)
    if (!property) return
    setWriteError('')
    try {
      const value = tableGroupMoveValue(row, property, target)
      if (value === undefined) return
      await actions.updateRowProperties(collection.id, [{ rowId: row.id, propertyId: property.id, value }])
      await loadBundle()
    } catch (cause) {
      setWriteError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const handleUpdateCell = (rowId: string, propId: string, value: unknown): void => {
    void actions.updateRowProperty(rowId, propId, value).then(() => loadBundle())
  }

  const updateScheduledDate = async (rowId: string, propertyId: string, value: unknown) => {
    setWriteError('')
    try {
      await actions.updateRowProperty(rowId, propertyId, value)
      await loadBundle()
    } catch (cause) {
      setWriteError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const createRowAndRefresh = async (initialProps?: BlockProperties, parentRowId?: string): Promise<string> => {
    const row = await actions.createRowForView(activeView.id, { initialProperties: initialProps, parentRowId })
    await loadBundle()
    return row.id
  }

  const updateSubItemView = async (edit: SubItemViewEdit) => {
    await actions.updateDatabaseSubItemView(activeView.id, edit)
    await loadBundle()
  }
  const subItemControls: SubItemViewControls | undefined = subItems?.enabled ? {
    config: subItems,
    rows: rowLayout.details,
    openNewRecord: Boolean(searchQuery.trim() || effectiveFilter || displayView.format.sub_items_filter === 'parents'),
    onAdd: (parentId, initialProperties) => createRowAndRefresh(initialProperties, parentId),
    onPromote: async rowId => {
      await actions.updateRowProperty(rowId, subItems.parent_property, [])
      await loadBundle()
    },
    onToggle: (rowId, collapsed) => {
      void updateSubItemView({ kind: 'collapse', rowId, collapsed }).catch(cause => setWriteError(String(cause)))
    }
  } : undefined

  const handleCreateRow = (initialProps?: BlockProperties): void => {
    void createRowAndRefresh(initialProps).catch(error => setWriteError(String(error)))
  }

  const createToolbarRecord = async (templateId?: string | null) => {
    if (missingDateProperty) return
    setWriteError('')
    const fallbackProperties = isDateView && dateProperty ? { [dateProperty.id]: { start: localToday() } } : undefined
    const row = await actions.createRowForView(activeView.id, { templateId, fallbackProperties })
    openRecord(row.id)
  }

  const createFromToolbar = () => {
    void createToolbarRecord().catch(error => setWriteError(error instanceof Error ? error.message : String(error)))
  }

  const closeSearch = () => {
    setSearchQuery('')
    setSearchOpen(false)
    requestAnimationFrame(() => searchTrigger.current?.focus({ preventScroll: true }))
  }

  const handleDeleteRow = (rowId: string): void => {
    void actions.deleteRow(rowId).then(() => loadBundle())
  }

  const handleAddProperty = async (
    name: string,
    type: PropertyType,
    extra?: {
      targetCollectionId?: string
      dualProperty?: boolean
      formulaExpression?: string
      rollup?: RollupConfiguration
    },
    placement?: DatabasePropertyPlacement
  ): Promise<void> => {
    if (type === 'relation' && actions.createRelationProperty) {
      await actions.createRelationProperty(
        collection.id, extra?.targetCollectionId || collection.id, name, extra?.dualProperty ?? true, placement
      )
    } else {
      await actions.addProperty(collection.id, buildProperty(), placement)
    }
    void loadBundle()

    function buildProperty(): PropertySchema {
      const propId = `prop_${crypto.randomUUID()}`
      return {
        id: propId,
        name,
        type,
        ...(type === 'select' || type === 'multi_select' ? { options: [] } : {}),
        ...(type === 'status'
          ? {
              options: [
                { id: `${propId}_todo`, value: 'Not started', color: 'gray' },
                { id: `${propId}_prog`, value: 'In progress', color: 'blue' },
                { id: `${propId}_done`, value: 'Done', color: 'green' }
              ]
            }
          : {}),
        ...(type === 'unique_id' ? { unique_id: { prefix: 'ID' } } : {}),
        ...(type === 'formula'
          ? { formula: { expression: extra?.formulaExpression ?? '' } }
          : {}),
        ...(type === 'rollup' && extra?.rollup ? { rollup: extra.rollup } : {})
      }
    }
  }

  const handleUpdateFormula = async (propertyId: string, expression: string, expected: string): Promise<void> => {
    await actions.updateFormula(collection.id, propertyId, expression, expected)
    await loadBundle()
  }

  async function writeSelectedRows<T>(write: () => Promise<T>) {
    // Keyboard repeat and the toolbar can target the same batch before the IPC response.
    if (bulkWritePending.current) throw new Error('A row update is already in progress')
    bulkWritePending.current = true
    setWriteError('')
    try {
      const result = await write()
      await loadBundle()
      return result
    } catch (error) {
      setWriteError(error instanceof Error ? error.message : String(error))
      throw error
    } finally {
      bulkWritePending.current = false
    }
  }

  const duplicateRows = (rowIds: string[]) => writeSelectedRows(async () => {
    const copies = await actions.duplicateRows(collection.id, rowIds, activeView.id)
    if (!copies.length) return
    // A transaction broadcast can supersede the request's own reload. Select the copies
    // alongside the applied bundle so hidden-row reconciliation never sees stale rows.
    selectionAfterDuplicate.current = {
      previous: rowSelection, next: { viewId: activeView.id, ids: new Set(copies.map(row => row.id)) }, after: loadSequence.current
    }
  })

  async function deleteSelectedRows(rowIds: string[]) {
    const requested = new Set(rowIds)
    const ids = selectedRowIds.filter(id => requested.has(id))
    if (!ids.length) return
    await writeSelectedRows(() => actions.deleteRows(collection.id, ids))
  }

  function selectView(viewId: string) {
    if (viewId !== activeViewId) {
      const database = databaseRoot.current
      if (database?.querySelector('[data-table-header-pinned]')) {
        database.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
      }
      selectionAfterDuplicate.current = undefined
      setRowSelection(null)
      setRecordMenu(undefined)
      setFilterSession(null)
    }
    setActiveViewId(viewId)
    if (reportedViewId.current !== viewId) {
      reportedViewId.current = viewId
      onSelectView?.(viewBlock.id, viewId)
    }
  }

  function activateCreatedView(created: CollectionViewRecord, after?: string) {
    loadSequence.current++
    setBundle(current => {
      if (!current || current.collection.id !== collection.id || current.views.some(view => view.id === created.id)) return current
      const views = current.views.slice()
      const index = after ? views.findIndex(view => view.id === after) : -1
      views.splice(index < 0 ? views.length : index + 1, 0, created)
      return { ...current, views }
    })
    selectView(created.id)
    setViewToFocus(created.id)
  }

  const handleAddView = (type: ViewType): void => {
    const label = VIEW_TYPES.find(v => v.type === type)?.label ?? type
    setAddViewOpen(false)
    setWriteError('')
    void actions.createView(collection.id, viewBlock.id, viewName.trim() || label, type)
      .then(created => activateCreatedView(created))
      .catch(error => setWriteError(error instanceof Error ? error.message : String(error)))
  }

  async function renameView(view: CollectionViewRecord, name: string) {
    if (name === view.name) return
    const updated = await actions.updateView(view.id, { name })
    loadSequence.current++
    setBundle(current => current && { ...current, views: current.views.map(item => item.id === view.id ? updated : item) })
  }

  const deleteView = async (viewId: string) => {
    const index = bundle.views.findIndex(view => view.id === viewId)
    const fallback = viewId === activeView.id
      ? (bundle.views[index - 1] ?? bundle.views[index + 1])?.id : activeView.id
    await actions.deleteView(viewBlock.id, viewId)
    loadSequence.current++
    setBundle(current => current && { ...current, views: current.views.filter(view => view.id !== viewId) })
    if (fallback) {
      selectView(fallback)
      setViewToFocus(fallback)
    }
  }

  async function moveView(viewId: string, target: ViewTabDrop, restoreFocus: boolean) {
    setWriteError('')
    await actions.moveView(viewBlock.id, viewId, target.id, target.side)
    await loadBundle()
    if (restoreFocus) setViewToFocus(viewId)
  }

  const moveViewBy = (viewId: string, direction: -1 | 1) => {
    const index = bundle.views.findIndex(view => view.id === viewId)
    const next = bundle.views[index + direction]
    return next ? moveView(viewId, { id: next.id, side: direction < 0 ? 'before' : 'after' }, true) : Promise.resolve()
  }

  function reportViewMove(error: unknown) {
    setWriteError(error instanceof Error ? error.message : String(error))
  }

  function clearViewDrag() {
    dragSource.current = undefined
    setDraggedView(undefined)
    setTabDrop(undefined)
  }

  const openFilter = (initialPropertyId?: string, initialPath?: number[], anchorElement?: HTMLButtonElement) => {
    setSortSession(null)
    setFilterSession({
      key: ++filterKey.current, viewId: activeView.id,
      original: activeView.query.filter ?? null, initialPropertyId, initialPath, anchorElement
    })
  }

  const applySorts = async (rules: SortRule[], expected: SortRule[]) => {
    await actions.updateDatabaseViewSorts(activeView.id, rules, expected)
    await loadBundle()
  }

  const quickSort = (property: string, direction: SortRule['direction']) => {
    setWriteError('')
    const rules = [{ property, direction }, ...savedSorts.filter(rule => rule.property !== property)]
    void applySorts(rules, savedSorts).catch(async error => {
      setWriteError(error instanceof Error ? error.message : String(error))
      try { await loadBundle() } catch { /* Keep the original write error visible. */ }
    })
  }

  const handleChangeAggregation = async (propertyId: string, next: string, expected: string) => {
    try {
      await actions.updateDatabaseViewAggregation(activeView.id, propertyId, next, expected)
    } catch (error) {
      // Refresh the selected calculation so the open menu can retry against the latest value.
      try { await loadBundle() } catch { /* Keep the mutation error for the menu. */ }
      throw error
    }
    await loadBundle()
  }

  const propertyLayout = supportsViewPropertyLayout(activeView.type) ? getViewPropertyLayout(collection.schema, activeView) : []
  const cardProperties = propertyLayout.filter(entry => entry.visible).map(entry => collection.schema[entry.property])
    .filter(property => property.type !== 'title')
  const showCardTitle = propertyLayout.find(entry => collection.schema[entry.property].type === 'title')?.visible ?? true
  const updatePropertyLayout = async (viewId: string, edit: ViewPropertyEdit) => {
    await actions.updateDatabaseViewPropertyLayout(viewId, edit)
    await loadBundle()
  }
  const updateColumnLayout = (edit: ViewPropertyEdit) => {
    setWriteError('')
    void updatePropertyLayout(activeView.id, edit).catch(cause => setWriteError(cause instanceof Error ? cause.message : String(cause)))
  }
  const columnActions: ColumnActions = {
    createOption: async (id, label) => {
      await actions.createOption(collection.id, id, label)
      await loadBundle()
    },
    updateOption: async (id, optionId, edit) => {
      await actions.updateOption(collection.id, id, optionId, edit)
      await loadBundle()
    },
    previewType: (id, type) => actions.previewPropertyConversion(collection.id, id, type),
    changeType: async (id, type, allowLoss, expectedLossToken) => {
      await actions.convertProperty(collection.id, id, type, allowLoss, expectedLossToken)
      await loadBundle()
    },
    rename: async (id, name, expectedName) => {
      await actions.renameProperty(collection.id, id, name, expectedName)
      await loadBundle()
    },
    resize: (propertyId, width) => updateColumnLayout({ kind: 'width', propertyId, width }),
    wrap: (propertyId, wrap) => updateColumnLayout({ kind: 'wrap', propertyId, wrap }),
    visibility: (propertyId, visible) => updateColumnLayout({ kind: 'visibility', propertyId, visible }),
    move: (propertyId, targetId) => updateColumnLayout({ kind: 'move', propertyId, targetId }),
    sort: quickSort,
    filter: openFilter,
    freeze: async id => {
      setWriteError('')
      try {
        await actions.setTableFrozenColumn(activeView.id, id)
        await loadBundle()
      } catch (error) {
        setWriteError(error instanceof Error ? error.message : String(error))
      }
    },
    duplicate: async id => {
      await actions.duplicateProperty(collection.id, id, activeView.id)
      void loadBundle()
    },
    remove: id => { void actions.deleteProperty(collection.id, id).then(loadBundle) }
  }

  return (
    <section ref={databaseRoot} data-database-view="" data-record-navigation-view={activeView.id}
      onContextMenu={event => {
        const target = cardRecordTarget(event.target)
        if (!target) return
        event.preventDefault()
        event.stopPropagation()
        openRecordMenu({ ...target, point: { x: event.clientX, y: event.clientY } })
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
            (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return
        const target = cardRecordTarget(event.target)
        if (!target) return
        event.preventDefault()
        event.stopPropagation()
        openRecordMenu(target)
      }}
      className="@container relative my-2 min-w-0 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {activeRecordMenu && actionRow && <RecordActions key={activeRecordMenu.key}
        target={activeRecordMenu} row={actionRow} count={actionIds.length} schema={collection.schema}
        relatedRowsById={bundle.relatedRowsById} relationships={relationships}
        onClose={restore => {
          setRecordMenu(current => current === activeRecordMenu ? undefined : current)
          if (restore && activeRecordMenu.restore?.isConnected) activeRecordMenu.restore.focus({ preventScroll: true })
        }}
        onRename={(value, expected) => saveRecordValue(actionRow.id, 'title', value, expected)}
        onOpen={(mode, newTab) => openRecordIn(actionRow.id, mode, newTab)}
        onCopy={async () => {
          if (actions.copyRecordLink) await actions.copyRecordLink(actionRow.id)
          else await navigator.clipboard.writeText(workspaceLink({ pageId: actionRow.id }))
        }}
        onFavorite={actions.toggleRecordFavorite && (async () => {
          await actions.toggleRecordFavorite!(actionRow.id)
          await loadBundle()
        })}
        onDuplicate={async () => {
          if (activeView.type === 'table') await duplicateRows(actionIds)
          else await writeSelectedRows(() => actions.duplicateRows(collection.id, actionIds))
        }}
        onMove={() => setMoveSelection({ rowIds: actionIds, anchor: activeRecordMenu.restore })}
        onDelete={() => writeSelectedRows(() => actions.deleteRows(collection.id, actionIds))}
        onPromote={subItemControls && subItemParentId(actionRow, subItemControls.config) ?
          () => subItemControls.onPromote(actionRow.id) : undefined}
        onChangeProperty={(propertyId, value) =>
          saveRecordValue(actionRow.id, propertyId, value, actionRow.properties[propertyId])}
        onEditOption={(propertyId, optionId, edit) => columnActions.updateOption(propertyId, optionId, edit)}
        onCreateOption={async (propertyId, name) => {
          await actions.createAndSelectOption(collection.id, propertyId, actionRow.id, name)
          await loadBundle()
        }}
        onOpenRelated={openRecord} />}

      {writeError && <div role="alert" className="py-1 text-sm text-[var(--accent-red)]">{writeError}</div>}
      {moveSelection && <DatabaseMoveDialog sourceId={collection.id} load={actions.listLinkedDatabaseSources}
        preview={destination => actions.previewDatabaseRowMove(collection.id, moveSelection.rowIds, destination)}
        onClose={() => {
          const anchor = moveSelection.anchor
          setMoveSelection(undefined)
          if (anchor?.isConnected) requestAnimationFrame(() => anchor.focus({ preventScroll: true }))
        }} move={async (destination, token) => {
          await actions.moveDatabaseRows(collection.id, moveSelection.rowIds, destination, token)
          setMoveSelection(undefined)
          setRowSelection(null)
          await loadBundle()
          requestAnimationFrame(() => databaseRoot.current?.querySelector<HTMLElement>('[data-view-tab][aria-selected="true"]')?.focus({ preventScroll: true }))
        }} />}
      {!fullPage && (
        <div className="mb-1 flex min-w-0 items-center gap-2 py-1">
          {collection.icon && <span className="text-[18px]"><PageIcon value={collection.icon} /></span>}
          {openSource}
          <input
            type="text"
            aria-label="Database title"
            defaultValue={collection.name}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') event.currentTarget.value = collection.name
              if (event.key === 'Enter' || event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                event.currentTarget.blur()
              }
            }}
            key={`${collection.id}:${collection.name}`}
            onBlur={(e) => {
              const nextName = e.target.value.trim() || 'Untitled Database'
              if (nextName !== collection.name) {
                void actions.updateCollection(collection.id, { name: nextName }).then(() => loadBundle())
              }
            }}
            className="selectable-text min-w-0 max-w-full rounded bg-transparent px-1 text-[20px] font-semibold tracking-tight hover:bg-[var(--bg-hover)] text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)]"
          />
        </div>
      )}

      <div
        ref={tableToolbar} data-database-toolbar
        className={'flex flex-wrap items-center justify-between [anchor-scope:--add-view] gap-x-2 gap-y-1 border-b border-[var(--border-subtle)] pb-px ' +
          (activeView.type === 'table' ? 'sticky top-0 z-[3] bg-[var(--bg-canvas)]' : 'relative')}
        onKeyDown={event => {
          if (!hasSelectedRows || event.key !== 'Escape' || event.defaultPrevented ||
              event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          const target = event.target
          if (!(target instanceof HTMLElement) || target.isContentEditable ||
              target.closest('input, textarea, select, [data-db-popup], [role="dialog"]')) return
          event.preventDefault()
          event.stopPropagation()
          if (target.closest('[role="toolbar"]')) {
            databaseRoot.current?.querySelector<HTMLInputElement>('tbody [data-row-selector] input:checked')
              ?.focus({ preventScroll: true })
          }
          setRowSelection(null)
        }}
      >
        <div className="flex min-w-24 max-w-full flex-1 items-center">
          <div ref={viewStrip} className="flex min-w-0 flex-1 items-center">
            <div ref={tabs} role="tablist" aria-label={t('数据库视图', 'Database views', true)}
              onDragOver={event => {
                if (!dragSource.current || !event.dataTransfer.types.includes(VIEW_TAB_MIME)) return
                event.preventDefault()
                event.stopPropagation()
                event.dataTransfer.dropEffect = 'move'
                const tabList = event.currentTarget
                const bounds = tabList.getBoundingClientRect()
                if (event.clientX < bounds.left + 18) tabList.scrollBy({ left: -18, behavior: 'instant' })
                else if (event.clientX > bounds.right - 18) tabList.scrollBy({ left: 18, behavior: 'instant' })
                const target = viewTabDrop(event)
                setTabDrop(current => target && target.id !== dragSource.current
                  ? current?.id === target.id && current.side === target.side ? current : target
                  : undefined)
              }}
              onDragLeave={event => {
                if (dragSource.current && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
                  setTabDrop(undefined)
                }
              }}
              onDrop={event => {
                const source = dragSource.current
                if (!source || event.dataTransfer.getData(VIEW_TAB_MIME) !== source) return
                event.preventDefault()
                event.stopPropagation()
                const target = viewTabDrop(event)
                clearViewDrag()
                if (target && source !== target.id) void moveView(source, target, source === activeView.id).catch(reportViewMove)
              }}
              className="min-w-0 overflow-x-auto [scrollbar-width:none]">
              <div ref={tabContents} className="flex w-max items-center">
                {bundle.views.map((v) => {
                  const meta = VIEW_TYPES.find((t) => t.type === v.type)
                  const Icon = meta?.icon ?? Table2
                  const isActive = v.id === activeView.id
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="tab"
                      data-view-tab={v.id}
                      data-view-drop={tabDrop?.id === v.id ? tabDrop.side : undefined}
                      data-view-dragged={draggedView === v.id || undefined}
                      draggable={bundle.views.length > 1}
                      onDragStart={event => {
                        event.stopPropagation()
                        dragSource.current = v.id
                        event.dataTransfer.setData(VIEW_TAB_MIME, v.id)
                        event.dataTransfer.effectAllowed = 'move'
                        setTabMenu(undefined)
                        setDraggedView(v.id)
                      }}
                      onDragEnd={event => {
                        event.stopPropagation()
                        clearViewDrag()
                      }}
                      aria-haspopup="dialog"
                      aria-keyshortcuts={bundle.views.length > 1 ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
                      aria-expanded={tabMenu?.viewId === v.id}
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      title={v.name}
                      onClick={event => {
                        if (isActive) setTabMenu(tabMenu?.viewId === v.id ? undefined : { viewId: v.id, anchor: event.currentTarget })
                        else selectView(v.id)
                      }}
                      onContextMenu={event => {
                        event.preventDefault()
                        event.stopPropagation()
                        setTabMenu({ viewId: v.id, anchor: event.currentTarget })
                      }}
                      onKeyDown={event => {
                        if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey &&
                            (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                          event.preventDefault()
                          event.stopPropagation()
                          void moveViewBy(v.id, event.key === 'ArrowLeft' ? -1 : 1).catch(reportViewMove)
                          return
                        }
                        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') ||
                            (isActive && event.key === 'ArrowDown')) {
                          event.preventDefault()
                          event.stopPropagation()
                          setTabMenu({ viewId: v.id, anchor: event.currentTarget })
                          return
                        }
                        const views = bundle.views
                        const current = views.findIndex(view => view.id === v.id)
                        let next = current
                        if (event.key === 'Home') next = 0
                        else if (event.key === 'End') next = views.length - 1
                        else if (event.key === 'ArrowRight') next = (current + 1) % views.length
                        else if (event.key === 'ArrowLeft') next = (current - 1 + views.length) % views.length
                        else return
                        event.preventDefault()
                        event.stopPropagation()
                        setTabMenu(undefined)
                        selectView(views[next].id)
                        setViewToFocus(views[next].id)
                      }}
                      className={`relative flex h-9 max-w-44 shrink-0 items-center gap-1.5 border-b-2 px-2 text-[13px] font-medium transition-colors hover:bg-[var(--bg-hover)] data-[view-dragged]:opacity-55 ${
                        isActive
                          ? 'border-current text-[var(--text-primary)]'
                          : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {tabDrop?.id === v.id && <span aria-hidden className={'pointer-events-none absolute inset-y-1 w-0.5 rounded bg-[var(--accent-blue)] ' +
                        (tabDrop.side === 'before' ? 'left-0' : 'right-0')} />}
                      <Icon size={15} className="shrink-0" />
                      <span className="truncate">{v.name}</span>
                      {isActive && <ChevronDown size={12} aria-hidden className="shrink-0 text-[var(--text-muted)]" />}
                    </button>
                  )
                })}
              </div>
            </div>
            {viewsOverflow && <button type="button" aria-label={t('更多视图', 'More views', true)} title={t('更多视图', 'More views', true)}
              aria-haspopup="dialog" aria-expanded={Boolean(viewListAnchor)} data-view-overflow
              onClick={event => {
                setAddViewOpen(false)
                setTabMenu(undefined)
                setViewListAnchor(viewListAnchor ? undefined : event.currentTarget)
              }}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
              <Ellipsis size={16} aria-hidden />
            </button>}
          </div>

          {viewsOverflow && viewListAnchor && <DatabaseViewList views={bundle.views} selectedId={activeView.id}
            anchor={viewListAnchor} onClose={restoreFocus => {
              setViewListAnchor(undefined)
              if (restoreFocus) viewListAnchor.focus({ preventScroll: true })
            }}
            onSelect={id => {
              setViewListAnchor(undefined)
              selectView(id)
              setViewToFocus(id)
            }}
            onManage={id => {
              const anchor = tabs.current?.querySelector<HTMLButtonElement>('[data-view-tab="' + CSS.escape(id) + '"]')
              if (!anchor) return
              anchor.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
              setViewListAnchor(undefined)
              setTabMenu({ viewId: id, anchor })
            }} />}

          {tabMenu && tabMenuView && <DatabaseViewTabMenu key={tabMenu.viewId} view={tabMenuView} anchor={tabMenu.anchor}
            canDelete={bundle.views.length > 1}
            canMoveLeft={bundle.views[0]?.id !== tabMenuView.id}
            canMoveRight={bundle.views.at(-1)?.id !== tabMenuView.id}
            onMove={direction => moveViewBy(tabMenuView.id, direction)}
            onClose={restoreFocus => {
              setTabMenu(current => current === tabMenu ? undefined : current)
              if (restoreFocus) tabMenu.anchor.focus({ preventScroll: true })
            }}
            onRename={name => renameView(tabMenuView, name)}
            onChangeLayout={async type => {
              await actions.updateView(tabMenuView.id, { type })
              if (tabMenuView.id === activeView.id) {
                setRowSelection(null)
                setFilterSession(null)
                setSortSession(null)
                selectionAfterDuplicate.current = undefined
              }
              await loadBundle()
            }}
            onPeekMode={async mode => {
              await actions.setDatabaseViewPeekMode(tabMenuView.id, mode)
              await loadBundle()
            }}
            onDuplicate={async () => activateCreatedView(await actions.duplicateView(viewBlock.id, tabMenuView.id), tabMenuView.id)}
            onCopyLink={copyViewLink ? () => copyViewLink(viewBlock.id, tabMenuView.id) : undefined}
            sidebarPin={actions.setViewSidebarPin ? {
              pinned: tabMenuView.format.sidebar_pin?.blockId === viewBlock.id,
              onChange: async pinned => {
                await actions.setViewSidebarPin!(viewBlock.id, tabMenuView.id, pinned)
                await loadBundle()
              }
            } : undefined}
            propertySettings={supportsViewPropertyLayout(tabMenuView.type) ? {
              schema: collection.schema,
              layout: getViewPropertyLayout(collection.schema, tabMenuView),
              onChange: edit => updatePropertyLayout(tabMenuView.id, edit)
            } : undefined}
            colorSettings={supportsConditionalColors(tabMenuView.type) ? {
              isTable: tabMenuView.type === 'table',
              rules: readDatabaseColorRules(tabMenuView.format.conditional_colors),
              properties: Object.values(collection.schema).filter(property => !['button', 'files'].includes(property.type)),
              relatedRowsById: bundle.relatedRowsById,
              onSave: async (draft, expected) => {
                await actions.updateDatabaseViewColors(tabMenuView.id, draft, expected)
                await loadBundle()
              }
            } : undefined}
            subItemSettings={subItemViewKind(tabMenuView.type) ? {
              enabled: Boolean(subItems?.enabled),
              onToggle: async enabled => {
                await actions.setDatabaseSubItems(collection.id, enabled)
                await loadBundle()
              },
              onChange: async edit => {
                await actions.updateDatabaseSubItemView(tabMenuView.id, edit)
                await loadBundle()
              }
            } : undefined}
            dependencies={tabMenuView.type === 'timeline' && dateProperties.length ? {
              enabled: Boolean(dependencies?.enabled),
              dates: dateProperties,
              settings: dependencyScheduling ?? {
                date_property: dateProperties.find(date => date.id === tabMenuView.format.date_property)?.id ?? dateProperties[0].id,
                mode: 'manual', avoid_weekends: false },
              onToggle: async enabled => {
                await actions.setDatabaseDependencies(collection.id, enabled)
                await loadBundle()
              },
              onSchedule: async settings => {
                await actions.updateDatabaseDependencyScheduling(collection.id, settings)
                await loadBundle()
              }
            } : undefined}
            onGalleryLayout={tabMenuView.type === 'gallery' ? async edit => {
              await actions.updateGalleryLayout(tabMenuView.id, edit)
              await loadBundle()
            } : undefined}
            onCalendarLayout={tabMenuView.type === 'calendar' ? async edit => {
              await actions.updateCalendarLayout(tabMenuView.id, edit)
              await loadBundle()
            } : undefined}
            onDelete={() => deleteView(tabMenuView.id)} />}

          <div ref={addViewLayer} className="shrink-0">
            <button data-layer-trigger
              type="button"
              title="新增视图"
              aria-expanded={addViewOpen}
              onClick={() => { setViewName(''); setAddViewOpen(v => !v) }}
              className="flex h-7 w-7 items-center justify-center [anchor-name:--add-view] rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Plus size={14} />
            </button>
            {addViewOpen && (
              <div data-db-popup="addView"
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
                  const choices = Array.from(event.currentTarget.querySelectorAll('button'))
                  const index = choices.indexOf(document.activeElement as HTMLButtonElement)
                  const delta = event.key === 'ArrowDown' ? 1 : -1
                  const start = index < 0 && delta < 0 ? 0 : index
                  const next = (start + delta + choices.length) % choices.length
                  event.preventDefault()
                  event.stopPropagation()
                  choices[next]?.focus()
                }}
                className="absolute top-[anchor(bottom)] left-[clamp(0px,anchor(left),max(0px,calc(100%_-_220px)))] z-40 mt-1 w-[220px] [position-anchor:--add-view] max-w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 shadow-xl">
                <input aria-label="View name" placeholder="View name" autoFocus
                  className="selectable-text mb-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[13px]"
                  value={viewName} onChange={event => setViewName(event.target.value)}
                  onKeyDown={event => {
                    if (!event.nativeEvent.isComposing && event.key === 'Enter') {
                      event.preventDefault()
                      handleAddView('table')
                    }
                  }} />
                {VIEW_TYPES.map((vt) => {
                  const Icon = vt.icon
                  return (
                    <button
                      key={vt.type}
                      type="button"
                      onClick={() => handleAddView(vt.type)}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Icon size={14} />
                      <span>{vt.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right controls: Filter, Sort, Search, New */}
        {activeView.type !== 'form' && <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-0.5 py-1">
          {fullPage && openSource}
          {(activeView.type === 'table' || activeView.type === 'list') && <TableGroupSettings key={activeView.id} grouping={groups && grouping}
            properties={properties.filter(property => canGroupTableBy(property.type))} onChange={updateGrouping} />}
          {activeView.type === 'board' && <BoardSettings key={activeView.id} view={activeView}
            property={boardProperty} properties={properties.filter(canGroupBoardBy)} onChange={updateBoardSettings} />}
          {isDateView && dateProperty && (
            <DateViewSettings key={activeView.id} properties={dateProperties} activeId={dateProperty.id}
              onChoose={async id => {
                await actions.ensureDatabaseViewDateProperty(activeView.id, id)
                await loadBundle()
              }} />
          )}
          <div className="relative">
            <button ref={filterTrigger} data-layer-trigger
              type="button"
              title={t('筛选', 'Filter', true)}
              aria-haspopup="dialog"
              aria-expanded={Boolean(editor)}
              onClick={() => {
                if (editor) setFilterSession(null)
                else openFilter()
              }}
              className={`flex h-7 items-center gap-1.5 rounded px-1.5 text-[13px] hover:bg-[var(--bg-hover)] ${
                ruleCount > 0
                  ? 'text-[var(--accent-blue)] font-medium'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Filter size={15} />
              <span className={`sr-only ${hasSelectedRows ? '@min-[820px]:not-sr-only' : '@min-[560px]:not-sr-only'}`}>{t('筛选', 'Filter', true)}{ruleCount > 0 ? ` (${ruleCount})` : ''}</span>
            </button>

            {editor && (
              <ViewFilterEditor key={editor.key}
                filter={editor.original}
                initialPropertyId={editor.initialPropertyId}
                initialPath={editor.initialPath}
                anchorElement={editor.anchorElement}
                properties={properties}
                relatedRowsById={bundle.relatedRowsById}
                onPreview={previewFilter}
                onApply={async (filter, expected) => {
                  await actions.updateDatabaseViewFilter(editor.viewId, filter, expected)
                  await loadBundle()
                }}
                onReload={async () => {
                  const latest = (await loadBundle())?.views.find(view => view.id === editor.viewId)
                  if (!latest) throw new Error('This view is no longer available.')
                  return latest.query.filter ?? null
                }}
                onClose={(restoreFocus, useAnchor = true) => {
                  setFilterSession(current => current?.key === editor.key ? null : current)
                  if (restoreFocus) requestAnimationFrame(() => {
                    if (editor.key !== filterKey.current) return
                    const target = useAnchor && editor.anchorElement?.isConnected ? editor.anchorElement : filterTrigger.current
                    target?.focus({ preventScroll: true })
                  })
                }}
              />
            )}
          </div>

          <div>
            <button ref={sortTrigger} data-layer-trigger
              type="button"
              title={t('排序', 'Sort', true)}
              aria-haspopup="dialog"
              aria-expanded={Boolean(sortEditor)}
              onClick={() => {
                setFilterSession(null)
                setSortSession(sortEditor ? null : {
                  key: ++sortKey.current, viewId: activeView.id, original: savedSorts, draft: savedSorts
                })
              }}
              className={`flex h-7 items-center gap-1.5 rounded px-1.5 text-[13px] hover:bg-[var(--bg-hover)] ${
                sortCount > 0
                  ? 'text-[var(--accent-blue)] font-medium'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <ArrowUpDown size={15} />
              <span className={`sr-only ${hasSelectedRows ? '@min-[820px]:not-sr-only' : '@min-[560px]:not-sr-only'}`}>{t('排序', 'Sort', true)}{sortCount > 0 ? ` (${sortCount})` : ''}</span>
            </button>

            {sortEditor && <ViewSortEditor key={sortEditor.key}
              original={sortEditor.original} draft={sortEditor.draft} properties={properties}
              onPreview={draft => setSortSession(current => current?.key === sortEditor.key ? { ...current, draft } : current)}
              onApply={applySorts}
              onReload={async () => {
                const latest = (await loadBundle())?.views.find(view => view.id === sortEditor.viewId)
                if (!latest) throw new Error('This view is no longer available.')
                return latest.query.sorts ?? []
              }}
              onClose={restore => {
                setSortSession(current => current?.key === sortEditor.key ? null : current)
                if (restore) sortTrigger.current?.focus({ preventScroll: true })
              }}
            />}
          </div>

          {!fullPage && (
            <button type="button" title="Open as full page" aria-label="Open as full page"
              onClick={() => {
                onSelectView?.(viewBlock.id, activeView.id)
                actions.onOpenRow(viewBlock.id, 'full')
              }}
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
              <Expand size={15} />
            </button>
          )}
          {searchOpen ? (
            <div className="flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5">
              <Search size={12} className="text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label={t('搜索数据库', 'Search database', true)}
                onKeyDown={event => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  event.stopPropagation()
                  closeSearch()
                }}
                placeholder="Type to search..."
                autoFocus
                className="selectable-text w-28 bg-transparent text-[12px] focus:outline-none"
              />
              <button
                type="button"
                aria-label="Clear search"
                onClick={closeSearch}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              ref={searchTrigger}
              title="搜索数据库"
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Search size={15} />
            </button>
          )}

          {selectedRows.length > 0 ? (
            <TableSelectionActions
              collection={collection}
              rows={selectedRows}
              relatedRowsById={bundle.relatedRowsById}
              onClear={() => setRowSelection(null)}
              onApply={(propertyId, value) => writeSelectedRows(() =>
                actions.updateRowProperties(collection.id, selectedRowIds.map(rowId => ({ rowId, propertyId, value })))
              )}
              onDuplicate={() => duplicateRows(selectedRowIds)}
              onMove={anchor => setMoveSelection({ rowIds: selectedRowIds, anchor })}
              onDelete={() => deleteSelectedRows(selectedRowIds)}
            />
          ) : (
            <div className="ml-1 flex h-7 items-stretch overflow-hidden rounded bg-[var(--accent-blue)] text-[12px] font-medium text-white">
              <button type="button" disabled={missingDateProperty} onClick={createFromToolbar}
                className="px-2.5 hover:bg-white/10 disabled:cursor-default disabled:opacity-40">{t('新建', 'New', true)}</button>
              <button type="button" aria-label="Database templates" title="Database templates"
                aria-haspopup="dialog" aria-expanded={Boolean(templateAnchor)}
                className="grid w-6 place-items-center border-l border-white/25 hover:bg-white/10"
                onClick={event => setTemplateAnchor(templateAnchor ? undefined : event.currentTarget)}>
                <ChevronDown size={12} aria-hidden />
              </button>
            </div>
          )}
        </div>}
      </div>

      {templateAnchor && !hasSelectedRows && <DatabaseTemplateMenu anchor={templateAnchor} templates={bundle.templates}
        canCreateRecord={!missingDateProperty} onClose={restoreFocus => {
          setTemplateAnchor(undefined)
          if (restoreFocus) templateAnchor.focus({ preventScroll: true })
        }}
        onCreate={async () => {
          const template = await actions.createTemplate(collection.id)
          actions.onOpenRow(template.id, 'full')
        }}
        onEdit={id => actions.onOpenRow(id, 'full')}
        onDuplicate={async id => {
          const copy = await actions.duplicateTemplate(collection.id, id)
          await loadBundle()
          return copy.id
        }}
        onDelete={async id => {
          await actions.trashTemplate(collection.id, id)
          await loadBundle()
        }}
        dateProperties={Object.values(collection.schema).filter(property => property.type === 'date')}
        onSetRepeat={async (id, repeat) => {
          await actions.setTemplateRepeat(collection.id, id, repeat)
          await loadBundle()
        }}
        databaseDefault={collection.format.default_template_id}
        viewDefault={activeView.format.default_template_id}
        onSetDefault={async (scope, id) => {
          await actions.setDatabaseDefaultTemplate(collection.id, scope === 'view' ? activeView.id : null, id)
          await loadBundle()
        }}
        onBlank={() => createToolbarRecord(null)}
        onUse={createToolbarRecord} />}

      <FilterSummary filter={activeView.query.filter} activePath={editor?.initialPath} properties={properties} relatedRowsById={bundle.relatedRowsById}
        onEdit={(path, trigger) => {
          if (editor?.anchorElement === trigger) setFilterSession(null)
          else openFilter(undefined, path, trigger)
        }} />

      {missingDateProperty && (
        <MissingDateProperty key={activeView.id} onAdd={async () => {
          await actions.ensureDatabaseViewDateProperty(activeView.id)
          await loadBundle()
        }} />
      )}
      {activeView.type !== 'form' && !missingDateProperty && searchQuery.trim() && filteredRows.length === 0 && (
        <div role="status" className="flex items-center gap-2 py-2 text-[13px] text-[var(--text-secondary)]">
          No matching records
          <button type="button" onClick={closeSearch} className="rounded px-1 text-[var(--accent-blue)] hover:bg-[var(--bg-hover)]">
            Clear search
          </button>
        </div>
      )}
      {activeView.type === 'form' && <DatabaseFormView key={activeView.id} collection={collection} view={activeView} relatedRowsById={bundle.relatedRowsById}
        onSave={async (settings, expected, additions) => {
          await actions.updateDatabaseForm(activeView.id, settings, expected, additions)
          await loadBundle()
        }}
        onSubmit={async (answers, expected, attachments) => {
          const row = await actions.submitDatabaseForm(activeView.id, answers, expected, attachments)
          await loadBundle()
          return row
        }}
        onOpenRow={openRecord}
        onViewResponses={responsesView ? () => selectView(responsesView.id) : undefined} />}

      {activeView.type === 'table' && (
        <TableView
          key={activeView.id}
          toolbarRef={tableToolbar}
          selectedRowIds={selectedRowIds}
          onSelectRows={ids => setRowSelection(ids.length ? { viewId: activeView.id, ids: new Set(ids) } : null)}
          columns={columnActions}
          collection={collection}
          view={displayView}
          rows={visibleRows}
          conditionalColors={conditionalColors}
          groups={rowLayout.groups}
          subItems={subItemControls}
          calculationRows={filteredRows}
          onToggleGroup={toggleGroup}
          onMoveToGroup={(row, target) => { void moveRecordToGroup(row, target) }}
          properties={properties}
          relatedRowsById={bundle.relatedRowsById}
          availableCollections={availableCollections}
          relationships={relationships}
          onUpdateCell={handleUpdateCell}
          onCreateRow={async initialProps => {
            try {
              return await createRowAndRefresh(initialProps)
            } catch (cause) {
              setWriteError(cause instanceof Error ? cause.message : String(cause))
            }
          }}
          onUpdateCells={async (changes, createRowIds, options) => {
            loadSequence.current++
            setWriteError('')
            // Choice pastes may normalize labels and create options in the same write.
            const normalizeChoices = options?.createMissingSelectOptions && changes.some(({ propertyId }) => {
              const type = collection.schema[propertyId]?.type
              return type === 'select' || type === 'multi_select'
            })
            if (!normalizeChoices) {
              const patches = new Map<string, BlockProperties>()
              for (const { rowId, propertyId, value } of changes) {
                const patch = patches.get(rowId) ?? {}
                patch[propertyId] = collection.schema[propertyId]?.type === 'title' && !Array.isArray(value)
                  ? plainTextToRichText(String(value ?? '')) : value
                patches.set(rowId, patch)
              }
              setBundle(current => current && { ...current, rows: current.rows.map(row => {
                const patch = patches.get(row.id)
                return patch ? { ...row, properties: { ...row.properties, ...patch } } : row
              }) })
            }
            try {
              await actions.updateRowProperties(collection.id, changes, createRowIds, options)
            } catch (error) {
              setWriteError(error instanceof Error ? error.message : String(error))
            } finally {
              await loadBundle()
            }
          }}
          onMoveRow={async (rowId, targetId, side) => {
            setWriteError('')
            try {
              await actions.moveTableRow(activeView.id, rowId, targetId, side)
              await loadBundle()
            } catch (error) {
              setWriteError(error instanceof Error ? error.message : String(error))
            }
          }}
          onDuplicateRows={duplicateRows}
          onRecordMenu={openRecordMenu}
          onDeleteRows={ids => {
            // The shared write handler already reports the failure in the toolbar.
            void deleteSelectedRows(ids).catch(() => {})
          }}
          onDeleteRow={handleDeleteRow}
          onOpenRow={openRecord}
          onEditOption={columnActions.updateOption}
          onCreateAndSelectOption={async (propertyId, rowId, name) => {
            await actions.createAndSelectOption(collection.id, propertyId, rowId, name)
            await loadBundle()
          }}
          onAddProperty={handleAddProperty}
          onUpdateFormula={handleUpdateFormula}
          onUpdateButton={async (propertyId, config, expected) => {
            await actions.setDatabaseButton(collection.id, propertyId, config, expected)
            await loadBundle()
          }}
          onChangeAggregation={handleChangeAggregation}
        />
      )}

      {activeView.type === 'board' && (
        <BoardView
          key={JSON.stringify([activeView.id, boardProperty?.id, boardSubgroupProperty?.id])}
          onMoveRow={(rowId, group, beforeId, sourceGroup, subgroup) => {
            setWriteError('')
            void actions.moveBoardRow(activeView.id, rowId, group, beforeId, boardProperty?.id ?? null, sourceGroup, subgroup)
              .then(loadBundle).catch(error => setWriteError(error instanceof Error ? error.message : String(error)))
          }}
          onMoveColumn={move => updateBoardSettings({ kind: 'move', ...move }).catch(error => {
            setWriteError(error instanceof Error ? error.message : String(error))
          })}
          collection={collection}
          view={displayView}
          rows={filteredRows}
          conditionalColors={conditionalColors}
          cardSubItems={cardSubItems}
          properties={cardProperties}
          subgroupProperty={boardSubgroupProperty}
          onToggleSubgroup={(propertyId, groupId, collapsed) => updateBoardSettings({ kind: 'subgroup_collapse', propertyId, groupId, collapsed }).catch(error => {
            setWriteError(error instanceof Error ? error.message : String(error))
          })}
          groupProperty={boardProperty}
          relatedRowsById={bundle.relatedRowsById}
          relationships={relationships}
          onUpdateFormula={handleUpdateFormula}
          onUpdateCell={handleUpdateCell}
          onCreateRow={handleCreateRow}
          onOpenRow={openRecord}
        />
      )}

      {activeView.type === 'timeline' && dateProperty && (
        <TimelineView
          key={JSON.stringify([activeView.id, dateProperty.id])}
          dateProp={dateProperty}
          scale={activeView.format.timeline_scale ?? 'day'}
          showTaskList={activeView.format.timeline_show_task_list !== false}
          rememberedDay={dateViewAnchors?.[activeView.id]}
          onNavigate={day => onDateViewNavigate?.(activeView.id, day)}
          onLayoutChange={async edit => {
            await actions.updateTimelineLayout(activeView.id, edit)
            await loadBundle()
          }}
          rows={visibleRows}
          conditionalColors={conditionalColors}
          subItems={subItemControls}
          dependencies={dependencies?.enabled ? {
            config: dependencies,
            scheduling: dependencyScheduling,
            collectionId: collection.id,
            candidates: bundle.rows,
            onLink: (rowId, targetId, direction, linked) => setRelationLink(rowId,
              direction === 'successor' ? dependencies.successor_property : dependencies.predecessor_property, targetId, linked)
          } : undefined}
          onUpdateCell={updateScheduledDate}
          onCreateRow={handleCreateRow}
          onOpenRow={openRecord}
        />
      )}

      {activeView.type === 'list' && (
        <ListView
          rows={visibleRows}
          conditionalColors={conditionalColors}
          groups={rowLayout.groups}
          onToggleGroup={toggleGroup}
          subItems={subItemControls}
          properties={cardProperties}
          schema={collection.schema}
          relatedRowsById={bundle.relatedRowsById}
          relationships={relationships}
          onUpdateFormula={handleUpdateFormula}
          onUpdateCell={handleUpdateCell}
          onCreateRow={handleCreateRow}
          onOpenRow={openRecord}
        />
      )}

      {activeView.type === 'gallery' && (
        <GalleryView
          key={activeView.id}
          view={displayView}
          rows={filteredRows}
          cardSubItems={cardSubItems}
          properties={cardProperties}
          schema={collection.schema}
          relatedRowsById={bundle.relatedRowsById}
          relationships={relationships}
          onUpdateFormula={handleUpdateFormula}
          showTitle={showCardTitle}
          loadContentPreviews={actions.getGalleryContentPreviews}
          onMoveCard={async (rowId, targetId, side) => {
            setWriteError('')
            try {
              await actions.moveGalleryCard(activeView.id, rowId, targetId, side)
              await loadBundle()
            } catch (cause) {
              setWriteError(cause instanceof Error ? cause.message : String(cause))
            }
          }}
          onUpdateCell={handleUpdateCell}
          onCreateRow={() => handleCreateRow()}
          onOpenRow={openRecord}
        />
      )}

      {activeView.type === 'calendar' && dateProperty && (
        <CalendarView
          key={activeView.id + (dateProperty?.id ?? '')}
          dateProp={dateProperty}
          mode={activeView.format.calendar_mode ?? 'month'}
          weekStart={activeView.format.calendar_week_start ?? weekStart}
          todayDay={today}
          rememberedDay={dateViewAnchors?.[activeView.id]}
          onNavigate={day => {
            setRecordMenu(undefined)
            onDateViewNavigate?.(activeView.id, day)
          }}
          rows={filteredRows}
          conditionalColors={conditionalColors}
          schema={collection.schema}
          properties={cardProperties}
          showPageIcon={activeView.format.show_page_icon}
          relatedRowsById={bundle.relatedRowsById}
          relationships={relationships}
          onUpdateFormula={handleUpdateFormula}
          cardSubItems={cardSubItems}
          onUpdateCell={updateScheduledDate}
          onDeleteRow={id => {
            void writeSelectedRows(() => actions.deleteRows(collection.id, [id])).catch(() => {})
          }}
          onScheduleDate={(rowId, value, expected) => saveRecordValue(rowId, dateProperty.id, value, expected)}
          onRecordMenu={openRecordMenu}
          activeRecordMenuId={activeRecordMenu?.rowId}
          onCreateRow={handleCreateRow}
          onOpenRow={openRecord}
        />
      )}

      {activeView.type === 'chart' && (
        <ChartView
          key={activeView.id}
          collection={collection}
          view={displayView}
          rows={filteredRows}
          relatedRows={bundle.relatedRowsById}
          relatedCollections={bundle.relatedCollectionsById}
          onOpenRow={openRecord}
          onChange={async edit => {
            await actions.updateChartLayout(activeView.id, edit)
            await loadBundle()
          }}
        />
      )}
    </section>
  )
}
