import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import type {
  TrashedPage,
  BlockRecord,
  BlockSubtree,
  BlockSelectionCommand,
  BreadcrumbItem,
  PageTreeNode,
  TabItemState,
  TabPageMetadata,
  TabSessionState,
  WorkspaceSnapshot
} from '@topia/core'
import { searchHighlights, searchTerms } from '@topia/core/shared'
import { TextContextMenu } from './components/TextContextMenu'
import { UiLanguageProvider } from '@topia/core/ui-language'
import { isEditorColor, type BlockEditorActions, type BlockPageDrag, type EditorColor } from '@topia/editor'
import { DatePreferencesProvider, type DatabaseViewport } from '@topia/database'
import { HomeView } from './components/HomeView'
import { MoveToDialog } from './components/MoveToDialog'
import { PageWorkspace, type PageSelectionSnapshot, type PageWorkspaceHandle } from './components/PageWorkspace'
import { QuickSearchDialog } from './components/QuickSearchDialog'
import { DEFAULT_RECORD_PEEK_WIDTH } from './components/ResizableRecordPeek'
import { SettingsDialog } from './components/SettingsDialog'
import { CssSnippetsHost } from './components/CssSnippetsHost'
import { PluginsHost } from './components/PluginsHost'
import { Sidebar } from './components/Sidebar'
import type { SidebarSectionState } from './components/SidebarSections'
import { TabBar } from './components/TabBar'
import { TrashDialog } from './components/TrashDialog'
import { closeTab, MAX_CLOSED_TABS, reopenTab, reorderTabs, type ClosedTab, type TabState } from './utils/tab-session'
import { applyBlockChange, applyToggleChange, keepNewerToggleRecords } from './utils/toggle-change'
import { defaultDesktopSettings, DESKTOP_SETTINGS_KEY, readDesktopSettings, type DesktopSettings } from './utils/desktop-settings'
import {
  applyThemePreference,
  readStoredTheme,
  type ThemePreference
} from './utils/theme'

const SESSION_KV_KEY = 'desktop_tab_session_v1'
type BlockMoveSelection = Parameters<NonNullable<BlockEditorActions['onRequestMoveTo']>>[1]

type DesktopSession = Omit<TabSessionState, 'theme'> & {
  theme?: ThemePreference
  closedTabs?: ClosedTab[]
  selectedDatabaseViews?: Record<string, string>
  dateViewAnchors?: Record<string, string>
  calendarAnchors?: Record<string, string>
  recordPeekWidth?: number
  lastEditorColor?: EditorColor
  sidebarSections?: SidebarSectionState
}

function flattenTreeMeta(nodes: PageTreeNode[], acc: Record<string, TabPageMetadata> = {}): Record<string, TabPageMetadata> {
  for (const node of nodes) {
    acc[node.id] = { title: node.title, icon: node.icon, databaseViews: node.databaseViews }
    if (node.children.length > 0) {
      flattenTreeMeta(node.children, acc)
    }
  }
  return acc
}

function rememberDatabaseView(tab: TabItemState, blockId: string, viewId?: string): TabItemState {
  if (!viewId || tab.selectedDatabaseViews?.[blockId] === viewId) return tab
  return { ...tab, selectedDatabaseViews: { ...tab.selectedDatabaseViews, [blockId]: viewId } }
}

function makeTab(pageId: string, viewId?: string): TabItemState {
  return rememberDatabaseView({
    id: crypto.randomUUID(),
    pageId,
    history: [pageId],
    historyIndex: 0,
    dateViewAnchors: {}
  }, pageId, viewId)
}

export function App() {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null)
  const [pageTree, setPageTree] = useState<PageTreeNode[]>([])
  const [trashedPages, setTrashedPages] = useState<TrashedPage[]>([])
  const [tabState, setTabState] = useState<TabState>({ tabs: [], activeTabId: '', closedTabs: [] })
  const tabStateRef = useRef(tabState)
  const pageWorkspace = useRef<PageWorkspaceHandle>(null)
  const blockPageDrag = useRef<BlockPageDrag | null>(null)
  const registerBlockPageDrag = useCallback((drag: BlockPageDrag) => {
    blockPageDrag.current = drag
    return () => { if (blockPageDrag.current === drag) blockPageDrag.current = null }
  }, [])
  const updateTabs = useCallback((update: (current: TabState) => TabState) => {
    const current = tabStateRef.current
    const next = update(current)
    if (next === current) return
    if (next.activeTabId !== current.activeTabId ||
        next.tabs.find(tab => tab.id === next.activeTabId)?.pageId !== current.tabs.find(tab => tab.id === current.activeTabId)?.pageId) {
      pageWorkspace.current?.rememberSelection()
    }
    tabStateRef.current = next
    setTabState(next)
  }, [])
  const { tabs, activeTabId, closedTabs } = tabState
  const reopenQueue = useRef(Promise.resolve())
  const [sidebarWidth, setSidebarWidth] = useState(250)
  const [recordPeekWidth, setRecordPeekWidth] = useState(DEFAULT_RECORD_PEEK_WIDTH)
  const [lastEditorColor, setLastEditorColor] = useState<EditorColor>()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [sidebarSections, setSidebarSections] = useState<SidebarSectionState>({})
  const [theme, setTheme] = useState<ThemePreference>(() => readStoredTheme())
  const [desktopSettings, setDesktopSettings] = useState(defaultDesktopSettings)

  const [activeSubtree, setActiveSubtree] = useState<BlockSubtree | null>(null)
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([])
  const scrollPositions = useRef(new Map<string, number>())
  const databaseViewports = useRef(new Map<string, DatabaseViewport>())
  const writingSelections = useRef(new Map<string, PageSelectionSnapshot>())
  const [restoreEditorFocus, setRestoreEditorFocus] = useState(true)

  const [searchTarget, setSearchTarget] = useState<{ pageId: string; blockId: string; query?: string; closed?: ReadonlySet<string> } | null>(null)
  const revealedSearchTarget = useRef<typeof searchTarget>(null)
  const loadGeneration = useRef(0)
  const appliedPageRead = useRef(0)
  const appliedBreadcrumbRead = useRef(0)
  const [searchMode, setSearchMode] = useState<'current' | 'new' | null>(null)
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'sharing'>(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [homeActive, setHomeActive] = useState(false)
  const [moveSource, setMoveSource] = useState<{ id: string; group?: BlockMoveSelection } | null>(null)
  const [hydrated, setHydrated] = useState(false)

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null,
    [tabs, activeTabId]
  )
  const activePageId = activeTab?.pageId ?? null
  const activePageRef = useRef(activePageId)
  activePageRef.current = activePageId

  const [offTreeTabMeta, setOffTreeTabMeta] = useState<Record<string, TabPageMetadata>>({})
  const [selectedDatabaseViews, setSelectedDatabaseViews] = useState<Record<string, string>>({})
  const tabDatabaseViews = useMemo(
    () => ({ ...selectedDatabaseViews, ...activeTab?.selectedDatabaseViews }),
    [selectedDatabaseViews, activeTab?.selectedDatabaseViews]
  )
  const [dateViewAnchors, setDateViewAnchors] = useState<Record<string, string>>({})
  const selectDatabaseView = useCallback((blockId: string, viewId: string) => {
    setSelectedDatabaseViews(prev => prev[blockId] === viewId ? prev : { ...prev, [blockId]: viewId })
    updateTabs(state => {
      const tab = state.tabs.find(tab => tab.id === activeTabId)
      if (!tab) return state
      const next = rememberDatabaseView(tab, blockId, viewId)
      if (next === tab) return state
      return { ...state, tabs: state.tabs.map(item => item === tab ? next : item) }
    })
  }, [activeTabId, updateTabs])
  const navigateDateView = useCallback((viewId: string, day: string) => {
    setDateViewAnchors(previous => previous[viewId] === day ? previous : { ...previous, [viewId]: day })
    updateTabs(state => {
      const tab = state.tabs.find(item => item.id === activeTabId)
      if (!tab || tab.dateViewAnchors?.[viewId] === day) return state
      const next = { ...tab, dateViewAnchors: { ...tab.dateViewAnchors, [viewId]: day } }
      return { ...state, tabs: state.tabs.map(item => item === tab ? next : item) }
    })
  }, [activeTabId, updateTabs])
  const treeTabMeta = useMemo(() => flattenTreeMeta(pageTree), [pageTree])
  const tabMetaByPageId = { ...offTreeTabMeta, ...treeTabMeta }

  useEffect(() => {
    if (!hydrated) return
    const ids = [...new Set(tabs.map(tab => tab.pageId).filter(id => !treeTabMeta[id]))]
    if (!ids.length) return
    let active = true
    void window.topia.getTabPageMetadata(ids).then(meta => {
      if (active) setOffTreeTabMeta(meta)
    }).catch(() => {})
    return () => { active = false }
  }, [hydrated, tabs, treeTabMeta])

  const loadWorkspaceMeta = useCallback(async () => {
    const [snap, tree, trash] = await Promise.all([
      window.topia.getSnapshot(),
      window.topia.getPageTree(),
      window.topia.getTrashedPages()
    ])
    setSnapshot(snap)
    setPageTree(tree)
    setTrashedPages(trash)
    return { snap, tree }
  }, [])

  const acknowledgeToggle = useCallback((block: BlockRecord) => {
    // Commit the save response before the optimistic editor state is released.
    flushSync(() => setActiveSubtree(current => applyToggleChange(current, block)))
  }, [])

  const loadActivePage = useCallback(async (pageId: string | null) => {
    const generation = ++loadGeneration.current
    if (!pageId) {
      appliedBreadcrumbRead.current = generation
      setActiveSubtree(null)
      setBreadcrumbs([])
      return
    }
    const [subtree, crumbs] = await Promise.all([
      window.topia.getBlockSubtree(pageId, 'page'),
      window.topia.getBreadcrumbs(pageId).catch(() => [])
    ])
    if (activePageRef.current === pageId && generation > appliedBreadcrumbRead.current) {
      appliedBreadcrumbRead.current = generation
      setBreadcrumbs(crumbs)
    }
    if (generation !== loadGeneration.current) return
    appliedPageRead.current = generation
    setActiveSubtree(current => keepNewerToggleRecords(subtree ?? null, current))
  }, [])

  useEffect(() => {
    if (activePageId && !homeActive) void window.topia.recordPageVisit(activePageId)
  }, [activePageId, activeTabId, homeActive])

  const refreshFormattedPage = useCallback(async (pageId: string) => {
    // A format IPC can finish after a tab switch. Never reopen the previous page.
    if (activePageRef.current !== pageId) return
    const generation = ++loadGeneration.current
    const subtree = await window.topia.getBlockSubtree(pageId, 'page')
    if (activePageRef.current === pageId && generation > appliedPageRead.current) {
      appliedPageRead.current = generation
      flushSync(() => setActiveSubtree(current => keepNewerToggleRecords(subtree ?? null, current)))
    }
  }, [])

  // Reveal collapsed ancestors for this navigation without writing page preferences to disk.
  const { visibleSubtree, revealedToggleIds, searchAncestors } = useMemo(() => {
    const revealedToggleIds: string[] = []
    const searchAncestors = new Set<string>()
    if (!activeSubtree || activeSubtree.root.id !== searchTarget?.pageId) {
      return { visibleSubtree: activeSubtree, revealedToggleIds, searchAncestors }
    }
    const blocks = { ...activeSubtree.blocks }
    let node = blocks[searchTarget.blockId]
    const seen = new Set<string>()
    while (node && node.parent_table === 'block' && !seen.has(node.id)) {
      seen.add(node.id)
      node = blocks[node.parent_id]
      if (node) searchAncestors.add(node.id)
      if (node?.format.toggle_collapsed && !searchTarget.closed?.has(node.id)) {
        blocks[node.id] = { ...node, format: { ...node.format, toggle_collapsed: false } }
        revealedToggleIds.push(node.id)
      }
    }
    return { visibleSubtree: { ...activeSubtree, blocks }, revealedToggleIds, searchAncestors }
  }, [activeSubtree, searchTarget])

  const editSelectedBlocks = useCallback((pageId: string, ids: string[], command: BlockSelectionCommand, locallyRevealed: string[] = []) => {
    const revealed = pageId === activeSubtree?.root.id ? [...revealedToggleIds, ...locallyRevealed] : locallyRevealed
    return window.topia.editSelectedBlocks(pageId, ids, command, revealed)
  }, [activeSubtree?.root.id, revealedToggleIds])

  const collapseRevealedBlock = useCallback((id: string) => {
    if (!searchAncestors.has(id)) return
    // A manual collapse takes precedence over the reveal from this navigation.
    setSearchTarget(target => target && !target.closed?.has(id) ? { ...target, closed: new Set(target.closed).add(id) } : target)
    if (revealedToggleIds.includes(id)) return activeSubtree?.blocks[id]
  }, [activeSubtree, revealedToggleIds, searchAncestors])

  useEffect(() => {
    if (searchMode || !searchTarget || revealedSearchTarget.current === searchTarget ||
        activePageId !== searchTarget.pageId || activeSubtree?.root.id !== activePageId || homeActive) return
    const editor = document.querySelector<HTMLElement>('[data-block-editor][data-editor-page-id="' + CSS.escape(activePageId) + '"]')
    const id = CSS.escape(searchTarget.blockId)
    const row = editor?.querySelector<HTMLElement>(`[data-block-id="${id}"], [data-table-row="${id}"]`)
    if (!row) return
    revealedSearchTarget.current = searchTarget
    const cells = row.hasAttribute('data-table-row') ? [...row.querySelectorAll<HTMLElement>('[data-simple-table-text]')] : []
    const pattern = searchTarget.query && searchHighlights(searchTerms(searchTarget.query))
    const matchingCell = (pattern ? cells.find(cell => cell.innerText.search(pattern) >= 0) : undefined) ?? cells[0]
    const focusTarget = matchingCell ?? row.querySelector<HTMLElement>(':scope > [tabindex="-1"]')
    const scrollTarget = matchingCell ?? row
    scrollTarget.scrollIntoView({ block: 'center', inline: 'nearest' })
    focusTarget?.focus({ preventScroll: true })
    const cellFrame = matchingCell?.closest('[data-table-column]')
    row.classList.add('ln-search-hit')
    cellFrame?.classList.add('ln-search-hit')
    const clearHighlight = () => {
      row.classList.remove('ln-search-hit')
      cellFrame?.classList.remove('ln-search-hit')
    }
    const timer = window.setTimeout(clearHighlight, 1600)
    return () => { clearTimeout(timer); clearHighlight() }
  }, [searchMode, searchTarget, activePageId, activeSubtree?.root.id, homeActive])

  // Initial hydration
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [{ tree }, savedSession, savedSettings] = await Promise.all([
        loadWorkspaceMeta(),
        window.topia.getKvState<DesktopSession>(SESSION_KV_KEY),
        window.topia.getKvState<DesktopSettings>(DESKTOP_SETTINGS_KEY).catch(() => undefined)
      ])
      if (cancelled) return
      setDesktopSettings(readDesktopSettings(savedSettings))

      const metaMap = flattenTreeMeta(tree)
      const fallbackPageId = tree[0]?.id ?? ''
      const legacyDateAnchors = savedSession?.dateViewAnchors ?? savedSession?.calendarAnchors ?? {}
      const migrate = (tab: TabItemState) => tab.dateViewAnchors ? tab : { ...tab, dateViewAnchors: legacyDateAnchors }
      const closed = Array.isArray(savedSession?.closedTabs) ? savedSession.closedTabs.slice(-MAX_CLOSED_TABS)
        .map(entry => ({ ...entry, tab: migrate(entry.tab) })) : []

      if (savedSession) {
        setSidebarWidth(savedSession.sidebarWidth || 250)
        const width = savedSession.recordPeekWidth
        if (typeof width === 'number' && Number.isFinite(width) && width > 0) setRecordPeekWidth(width)
        if (isEditorColor(savedSession.lastEditorColor)) setLastEditorColor(savedSession.lastEditorColor)
        setSidebarCollapsed(Boolean(savedSession.sidebarCollapsed))
        setSidebarSections(savedSession.sidebarSections ?? {})
        const savedTabs = savedSession.tabs ?? []
        // Records and inline databases are valid tab destinations outside the sidebar tree.
        const offTreeIds = [...new Set(savedTabs.map(tab => tab.pageId).filter(id => !metaMap[id]))]
        const metadata = offTreeIds.length ? await window.topia.getTabPageMetadata(offTreeIds) : {}
        if (cancelled) return
        setOffTreeTabMeta(metadata)
        setSelectedDatabaseViews(savedSession.selectedDatabaseViews ?? {})
        setDateViewAnchors(legacyDateAnchors)
        const validTabs = savedTabs.filter(t => metaMap[t.pageId] || metadata[t.pageId]).map(migrate)
        if (validTabs.length > 0) {
          const activeExists = validTabs.some((t) => t.id === savedSession.activeTabId)
          updateTabs(() => ({ tabs: validTabs, activeTabId: activeExists ? savedSession.activeTabId : validTabs[0].id, closedTabs: closed }))
          setHydrated(true)
          return
        }
      }

      if (fallbackPageId) {
        const initialTab = makeTab(fallbackPageId)
        updateTabs(() => ({ tabs: [initialTab], activeTabId: initialTab.id, closedTabs: closed }))
      } else updateTabs(state => ({ ...state, closedTabs: closed }))
      setHydrated(true)
    })()

    return () => {
      cancelled = true
    }
  }, [loadWorkspaceMeta, updateTabs])

  // Load page content whenever activePageId changes
  useEffect(() => {
    void loadActivePage(activePageId)
  }, [activePageId, loadActivePage])

  // Persist tabs and panel preferences to SQLite kv_state.
  useEffect(() => {
    if (!hydrated) return
    const session: DesktopSession = {
      selectedDatabaseViews,
      dateViewAnchors,
      tabs,
      activeTabId,
      closedTabs,
      sidebarWidth,
      recordPeekWidth,
      lastEditorColor,
      sidebarCollapsed,
      sidebarSections,
      theme
    }
    void window.topia.setKvState(SESSION_KV_KEY, session)
  }, [hydrated, tabs, activeTabId, closedTabs, sidebarWidth, recordPeekWidth, lastEditorColor, sidebarCollapsed, sidebarSections, theme, selectedDatabaseViews, dateViewAnchors])

  // Subscribe to real-time workspace changes (including future MCP edits)
  useEffect(() => {
    return window.topia.onWorkspaceChanged(({ toggleChange, blockChange }) => {
      const single = toggleChange ?? blockChange
      if (single) {
        const { block, canUndo, canRedo } = single
        setActiveSubtree(current => (toggleChange ? applyToggleChange(current, block) : applyBlockChange(current, block)))
        setSnapshot(current => current && (current.canUndo !== canUndo || current.canRedo !== canRedo)
          ? { ...current, canUndo, canRedo }
          : current)
        return
      }
      void loadWorkspaceMeta()
      if (activePageId) {
        void loadActivePage(activePageId)
      }
    })
  }, [loadWorkspaceMeta, loadActivePage, activePageId])

  // Sync theme if changed across windows
  useEffect(() => {
    const onStorage = (e: StorageEvent): void => {
      if (e.key === 'color-scheme') {
        const next = readStoredTheme()
        setTheme(next)
        applyThemePreference(next)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const navigateInActiveTab = useCallback(
    (pageId: string, blockId?: string, query?: string, viewId?: string) => {
      setSearchTarget(blockId ? { pageId, blockId, query } : null)
      setHomeActive(false)
      setRestoreEditorFocus(true)
      updateTabs(state => {
        if (state.tabs.length === 0) {
          const created = makeTab(pageId, viewId)
          return { ...state, tabs: [created], activeTabId: created.id }
        }
        const tabs = state.tabs.map((tab) => {
          if (tab.id !== state.activeTabId) return tab
          const updated = rememberDatabaseView(tab, pageId, viewId)
          if (tab.pageId === pageId) return updated
          const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), pageId]
          return {
            ...updated,
            pageId,
            history: nextHistory,
            historyIndex: nextHistory.length - 1
          }
        })
        return { ...state, tabs }
      })
    },
    [updateTabs]
  )

  const handleNewTab = useCallback(() => setSearchMode('new'), [])
  const selectTab = useCallback((id: string, keepTabFocus = false) => {
    setHomeActive(false)
    setSearchTarget(null)
    setRestoreEditorFocus(!keepTabFocus)
    updateTabs(state => state.activeTabId === id ? state : { ...state, activeTabId: id })
  }, [updateTabs])
  const openNewTab = useCallback((pageId: string, blockId?: string, query?: string, viewId?: string) => {
    const created = makeTab(pageId, viewId)
    updateTabs(state => ({ ...state, tabs: [...state.tabs, created], activeTabId: created.id }))
    setHomeActive(false)
    setRestoreEditorFocus(true)
    setSearchTarget(blockId ? { pageId, blockId, query } : null)
  }, [updateTabs])

  const openPage = useCallback((pageId: string, newTab?: boolean) => {
    if (newTab) openNewTab(pageId)
    else navigateInActiveTab(pageId)
  }, [navigateInActiveTab, openNewTab])

  const openDatabaseView = useCallback((blockId: string, viewId: string, newTab?: boolean) => {
    if (newTab) openNewTab(blockId, undefined, undefined, viewId)
    else navigateInActiveTab(blockId, undefined, undefined, viewId)
  }, [navigateInActiveTab, openNewTab])

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const current = tabStateRef.current
      const tab = current.tabs.find(candidate => candidate.id === tabId)
      if (!tab) return
      const next = closeTab(current, tabId, scrollPositions.current.get(`${tabId}:${tab.pageId}`))
      if (next !== current && tabId === current.activeTabId) {
        setSearchTarget(null)
        setRestoreEditorFocus(true)
      }
      updateTabs(() => next)
    },
    [updateTabs]
  )

  const handleReopenTab = useCallback(() => {
    reopenQueue.current = reopenQueue.current.then(async () => {
      while (tabStateRef.current.closedTabs.length) {
        const closed = tabStateRef.current.closedTabs
        const ids = [...new Set(closed.flatMap(({ tab }) => tab.history))]
        const metadata = await window.topia.getTabPageMetadata(ids)
        const current = tabStateRef.current
        if (current.closedTabs !== closed) continue
        const { state, restored } = reopenTab(current, new Set(Object.keys(metadata)))
        if (restored) {
          const { id, pageId } = restored.tab
          if (typeof restored.scrollTop === 'number') scrollPositions.current.set(`${id}:${pageId}`, restored.scrollTop)
          setHomeActive(false)
          setSearchMode(null)
          setSearchTarget(null)
          setRestoreEditorFocus(true)
        }
        updateTabs(() => state)
        return
      }
    }).catch(() => {})
  }, [updateTabs])

  const handleReorderTab = useCallback((sourceId: string, targetId: string, side: 'before' | 'after') => {
    updateTabs(state => {
      const tabs = reorderTabs(state.tabs, sourceId, targetId, side)
      return tabs === state.tabs ? state : { ...state, tabs }
    })
  }, [updateTabs])

  const handleGoBack = useCallback(() => {
    setSearchTarget(null)
    setRestoreEditorFocus(true)
    updateTabs(state => ({
      ...state,
      tabs: state.tabs.map(tab => {
        if (tab.id !== state.activeTabId || tab.historyIndex <= 0) return tab
        const nextIdx = tab.historyIndex - 1
        return { ...tab, historyIndex: nextIdx, pageId: tab.history[nextIdx] }
      })
    }))
  }, [updateTabs])

  const handleGoForward = useCallback(() => {
    setSearchTarget(null)
    setRestoreEditorFocus(true)
    updateTabs(state => ({
      ...state,
      tabs: state.tabs.map(tab => {
        if (tab.id !== state.activeTabId || tab.historyIndex >= tab.history.length - 1) return tab
        const nextIdx = tab.historyIndex + 1
        return { ...tab, historyIndex: nextIdx, pageId: tab.history[nextIdx] }
      })
    }))
  }, [updateTabs])

  const handleCreatePage = useCallback(
    async (parentId: string, parentTable: 'space' | 'block') => {
      const created = await window.topia.createPage({
        parentId,
        parentTable,
        title: '',
        icon: '📄'
      })
      navigateInActiveTab(created.id)
    },
    [navigateInActiveTab]
  )

  const handleTrashPage = useCallback(
    async (pageId: string) => {
      await window.topia.trashBlock(pageId)
      const { tree } = await loadWorkspaceMeta()
      if (pageId === activePageId) {
        const nextPage = tree[0]?.id ?? null
        if (nextPage) navigateInActiveTab(nextPage)
      }
    },
    [activePageId, loadWorkspaceMeta, navigateInActiveTab]
  )

  const handleChangeTheme = useCallback((pref: ThemePreference) => {
    setTheme(pref)
    applyThemePreference(pref)
  }, [])

  useLayoutEffect(() => {
    document.documentElement.dataset.desktopAppearance = desktopSettings.appearance
  }, [desktopSettings.appearance])

  useEffect(() => {
    const root = document.documentElement
    if (desktopSettings.contrast === 'system') delete root.dataset.contrast
    else root.dataset.contrast = desktopSettings.contrast
  }, [desktopSettings.contrast])

  useEffect(() => {
    const language = desktopSettings.language === 'default' ? 'zh-CN' : desktopSettings.language
    document.documentElement.lang = language
    document.title = language === 'zh-CN' ? '桃源' : 'Topia'
  }, [desktopSettings.language])

  async function saveDesktopSettings(settings: DesktopSettings) {
    await window.topia.setKvState(DESKTOP_SETTINGS_KEY, settings)
    setDesktopSettings(settings)
  }

  // Electron menu shortcut commands + keyboard shortcuts
  useEffect(() => {
    const openLinkOrSearch = (): void => {
      const request = new Event('topia:edit-selection-link', { bubbles: true, cancelable: true })
      if (window.dispatchEvent(request)) setSearchMode('current')
    }
    const unsubMenu = window.topia.onShortcutCommand((command) => {
      if (document.querySelector('dialog[data-desktop-settings][open]') && command !== 'open-settings') {
        if (command === 'workspace-undo' || command === 'workspace-redo') {
          document.execCommand(command === 'workspace-undo' ? 'undo' : 'redo')
        }
        return
      }
      if (command === 'find-in-page') window.dispatchEvent(new Event('topia:find-in-page', { cancelable: true }))
      else if (command === 'quick-search') openLinkOrSearch()
      else if (command === 'open-settings') setSettingsOpen(true)
      else if (command === 'new-tab') handleNewTab()
      else if (command === 'close-tab' && activeTabId) handleCloseTab(activeTabId)
      else if (command === 'reopen-tab') handleReopenTab()
      else if (command === 'toggle-sidebar') setSidebarCollapsed((c) => !c)
      else if (command === 'workspace-undo' || command === 'workspace-redo') {
        // Give the cross-block selection bridge the same ordering as a DOM keydown.
        const active = document.activeElement
        if (active && !active.dispatchEvent(new Event('topia:' + command, { cancelable: true }))) return
        if (active?.matches('[role="gridcell"][data-editing="true"] [data-cell-editor], [data-editor-menu="bubble"] input, [data-editor-menu="link"] input')) {
          document.execCommand(command === 'workspace-undo' ? 'undo' : 'redo')
          return
        }
        active?.dispatchEvent(new Event('topia:flush-edit'))
        if (command === 'workspace-undo') void window.topia.undo()
        else void window.topia.redo()
      } else if (command === 'new-page' && snapshot?.spaces[0]) {
        void handleCreatePage(snapshot.spaces[0].id, 'space')
      }
    })

    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey
      if (!mod || e.defaultPrevented || e.isComposing || e.keyCode === 229) return

      const key = e.key.toLowerCase()
      if (key === ',' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        setSettingsOpen(true)
        return
      }
      if (document.querySelector('dialog[data-desktop-settings][open]')) return

      if (key === 'f' && !e.shiftKey && !e.altKey) {
        if (!window.dispatchEvent(new Event('topia:find-in-page', { cancelable: true }))) e.preventDefault()
      } else if (key === 'p' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        setSearchMode('current')
      } else if (key === 'k' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        openLinkOrSearch()
      } else if (key === 'r' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        window.location.reload()
      } else if (key === 't' && !e.altKey) {
        e.preventDefault()
        if (e.shiftKey) {
          if (!e.repeat) handleReopenTab()
        } else handleNewTab()
      } else if (key === 'w') {
        e.preventDefault()
        if (activeTabId) handleCloseTab(activeTabId)
      } else if (key === '\\') {
        e.preventDefault()
        setSidebarCollapsed((c) => !c)
      } else if (!e.shiftKey && !e.altKey && /^[1-9]$/.test(key)) {
        const idx = Number(key) - 1
        if (tabs[idx]) {
          e.preventDefault()
          selectTab(tabs[idx].id)
        }
      } else if (key === 'z') {
        const el = document.activeElement as HTMLElement | null
        const tag = (el?.tagName || '').toLowerCase()
        const selectedGridCell = el?.closest('[role="gridcell"][data-editing="false"]')
        if (!selectedGridCell && (tag === 'input' || tag === 'textarea' || el?.isContentEditable)) return
        e.preventDefault()
        if (e.shiftKey) void window.topia.redo()
        else void window.topia.undo()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      unsubMenu()
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [activeTabId, handleCloseTab, handleCreatePage, handleNewTab, handleReopenTab, snapshot, tabs, selectTab])

  return (
    <UiLanguageProvider value={desktopSettings.language}>
    <TextContextMenu />
    <CssSnippetsHost />
    <PluginsHost />
    <DatePreferencesProvider value={desktopSettings.dates}>
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      style={{ '--desktop-sidebar-width': `min(${sidebarWidth}px, 60vw)` } as CSSProperties}>
      <TabBar
        platform={window.topia.platform}
        tabs={tabs}
        activeTabId={activeTabId}
        tabMetaByPageId={tabMetaByPageId}
        sidebarCollapsed={sidebarCollapsed}
        canGoBack={Boolean(activeTab && activeTab.historyIndex > 0)}
        canGoForward={Boolean(activeTab && activeTab.historyIndex < activeTab.history.length - 1)}
        onSelectTab={selectTab}
        onCloseTab={handleCloseTab}
        onReorderTab={handleReorderTab}
        onNewTab={handleNewTab}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
      />

      <div data-desktop-body="" className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          blockPageDrag={blockPageDrag}
          collapsed={sidebarCollapsed}
          sections={sidebarSections}
          setSections={setSidebarSections}
          spaces={snapshot?.spaces ?? []}
          pageTree={pageTree}
          favorites={snapshot?.favorites ?? []}
          pinnedDatabaseViews={snapshot?.pinnedDatabaseViews ?? []}
          trashCount={snapshot?.trashCount ?? 0}
          activePageId={activePageId}
          activeDatabaseViewId={activePageId ? tabDatabaseViews[activePageId] : undefined}
          homeActive={homeActive}
          onResize={setSidebarWidth}
          onOpenHome={() => { pageWorkspace.current?.rememberSelection(); setHomeActive(true) }}
          onSelectPage={openPage}
          onSelectDatabaseView={openDatabaseView}
          onCreatePage={(parentId, parentTable) => void handleCreatePage(parentId, parentTable)}
          onDuplicatePage={(pageId) => {
            void window.topia.duplicateBlock(pageId).then((dup) => navigateInActiveTab(dup.id))
          }}
          onToggleFavorite={(pageId) => void window.topia.toggleFavorite(pageId)}
          onMovePageToDialog={(pageId) => setMoveSource({ id: pageId })}
          onMovePageDirect={(input) => void window.topia.moveBlock(input)}
          onTrashPage={(pageId) => void handleTrashPage(pageId)}
          onOpenSearch={() => setSearchMode('current')}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenTrash={() => setTrashOpen(true)}
        />

        {homeActive ? (
          <HomeView
            profileName={desktopSettings.profile.name}
            dateFormat={desktopSettings.dates.dateFormat}
            onSelectPage={openPage}
            onCreatePage={() => {
              if (snapshot?.spaces[0]) {
                void handleCreatePage(snapshot.spaces[0].id, 'space')
              }
            }}
            onCreateDatabase={() => {
              if (snapshot?.spaces[0]) {
                void window.topia
                  .createDatabase({
                    parentId: snapshot.spaces[0].id,
                    parentTable: 'space',
                    name: 'Untitled Database',
                    inline: false
                  })
                  .then(({ block }) => navigateInActiveTab(block.id))
              }
            }}
          />
        ) : (
          <PageWorkspace
            workspacePath={snapshot?.workspacePath ?? ''}
            ref={pageWorkspace}
            onShareSettings={() => setSettingsOpen('sharing')}
            tabId={activeTabId}
            recordPeekWidth={recordPeekWidth}
            onResizeRecordPeek={setRecordPeekWidth}
            lastEditorColor={lastEditorColor}
            onRememberColor={setLastEditorColor}
            selectedDatabaseViews={tabDatabaseViews}
            onSelectDatabaseView={selectDatabaseView}
            dateViewAnchors={activeTab?.dateViewAnchors}
            onDateViewNavigate={navigateDateView}
            key={`${activeTabId}:${activePageId ?? ''}`}
            scrollPositions={scrollPositions.current}
            databaseViewports={databaseViewports.current}
            writingSelections={writingSelections.current}
            restoreEditorFocus={restoreEditorFocus}
            onCollapseRevealedBlock={collapseRevealedBlock}
            onToggleSaved={acknowledgeToggle}
            searchBlockId={searchTarget?.pageId === activePageId ? searchTarget?.blockId : undefined}
            subtree={visibleSubtree?.root.id === activePageId ? visibleSubtree : null}
            editSelectedBlocks={editSelectedBlocks}
            registerBlockPageDrag={registerBlockPageDrag}
            breadcrumbs={breadcrumbs}
            canUndo={Boolean(snapshot?.canUndo)}
            canRedo={Boolean(snapshot?.canRedo)}
            onNavigatePage={navigateInActiveTab}
            onOpenInNewTab={openNewTab}
            onRequestMoveTo={(id, group) => setMoveSource({ id, group })}
            onUndo={() => void window.topia.undo()}
            onRedo={() => void window.topia.redo()}
            onToggleFavorite={(pageId) => void window.topia.toggleFavorite(pageId)}
            onTrashPage={(pageId) => void handleTrashPage(pageId)}
            onRefreshFormattedPage={refreshFormattedPage}
            onRefresh={() => {
              void loadWorkspaceMeta()
              void loadActivePage(activePageId)
            }}
          />
        )}
      </div>

      <MoveToDialog
        blockId={moveSource?.id ?? null}
        excludedIds={moveSource?.group?.ids}
        defaultSpace={moveSource?.group && !moveSource.group.pagesOnly ? undefined : snapshot?.spaces[0]}
        onMove={async (targetParentId, targetParentTable) => {
          if (!moveSource) return
          if (moveSource.group) {
            await editSelectedBlocks(moveSource.group.pageId, moveSource.group.ids,
              targetParentTable === 'space' ? { type: 'moveToSpace', spaceId: targetParentId } : { type: 'moveTo', pageId: targetParentId },
              moveSource.group.revealedToggleIds)
          } else await window.topia.moveBlock({ blockId: moveSource.id, targetParentId, targetParentTable })
        }}
        onClose={() => setMoveSource(null)}
      />

      <QuickSearchDialog
        open={searchMode !== null}
        newTab={searchMode === 'new'}
        onCreatePage={searchMode === 'new' && snapshot?.spaces[0] ? () => {
          setSearchMode(null)
          void window.topia.createPage({ parentId: snapshot.spaces[0].id, parentTable: 'space', title: '' })
            .then(page => openNewTab(page.id))
        } : undefined}
        currentPageId={homeActive ? null : activePageId}
        onClose={() => setSearchMode(null)}
        onSelectPage={(pageId, blockId, query) => {
          if (searchMode === 'new') openNewTab(pageId, blockId, query)
          else navigateInActiveTab(pageId, blockId, query)
        }}
      />

      <SettingsDialog
        open={Boolean(settingsOpen) && hydrated}
        initialSection={settingsOpen === 'sharing' ? 'sharing' : undefined}
        space={snapshot?.spaces[0]}
        workspacePath={snapshot?.workspacePath ?? ''}
        settings={desktopSettings}
        onSaveSettings={saveDesktopSettings}
        sidebarSections={sidebarSections}
        setSidebarSections={setSidebarSections}
        onRenameWorkspace={async (id, name) => {
          await window.topia.renameSpace(id, name)
          await loadWorkspaceMeta()
        }}
        theme={theme}
        onChangeTheme={handleChangeTheme}
        onClose={() => setSettingsOpen(false)}
      />

      <TrashDialog
        open={trashOpen}
        pages={trashedPages}
        onRestore={async pageId => {
          await window.topia.restoreBlock(pageId)
          await loadWorkspaceMeta()
          navigateInActiveTab(pageId)
          setTrashOpen(false)
        }}
        onDeletePermanent={async pageId => {
          await window.topia.permanentlyDeleteBlock(pageId)
          await loadWorkspaceMeta()
        }}
        onEmptyTrash={async () => {
          const { emptyTrash } = window.topia
          const restartMessage = desktopSettings.language === 'en-US'
            ? 'This window is using an older desktop process. Restart Topia, then empty the trash.'
            : '当前窗口仍在使用旧版桌面进程。请退出桃源后重新启动，再清空回收站。'
          if (typeof emptyTrash !== 'function') throw new Error(restartMessage)
          try {
            await emptyTrash()
          } catch (error) {
            // Reloading the renderer can update the preload while the old main process still owns IPC.
            if (error instanceof Error && error.message.includes("No handler registered for 'workspace:emptyTrash'")) {
              throw new Error(restartMessage)
            }
            throw error
          }
          await loadWorkspaceMeta()
        }}
        onClose={() => setTrashOpen(false)}
      />
    </div>
    </DatePreferencesProvider>
    </UiLanguageProvider>
  )
}
