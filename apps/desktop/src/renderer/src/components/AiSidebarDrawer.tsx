import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUp,
  Brain,
  Check,
  Copy,
  FileText,
  Folder,
  History,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  SquarePen,
  SquarePlus,
  Trash2,
  Square,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { richTextToPlainText, type BlockSubtree, type PageTreeNode } from '@topia/core/shared'
import { useUiText } from '@topia/core/ui-language'
import type { AiChatMessage, AiProgress, AiConfig, AiReasoningEffort, AiToolCallRecord } from '../../../shared/ipc'
import { AiMarkdown } from './AiMarkdown'
import { AiVendorIcon } from './AiVendorIcon'

interface AiSidebarSource {
  pageId: string
  title: string
}

interface SidebarChatTurn {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  toolCalls?: AiToolCallRecord[]
  sources?: AiSidebarSource[]
  model?: string
  pending?: boolean
  interrupted?: boolean
  notice?: string
  error?: boolean
}

interface AttachedPage {
  id: string
  title: string
  path?: string
  hasChildren?: boolean
}

interface ChatTabSession {
  id: string
  title: string
  messages: SidebarChatTurn[]
  input: string
  attachedPages: AttachedPage[]
  includeCurrentPage: boolean
  lastUsageTokens: number | null
  updatedAt: number
}

interface SavedConversation {
  id: string
  title: string
  messages: SidebarChatTurn[]
  attachedPages?: AttachedPage[]
  lastUsageTokens?: number | null
  updatedAt: number
}

interface PersistedAiSessions {
  tabs: ChatTabSession[]
  activeTabId: string
  history: SavedConversation[]
}

interface AiSidebarDrawerProps {
  workspacePath: string
  currentPageId: string
  currentPageTitle: string
  currentPageText: string
  onNavigatePage: (pageId: string, blockId?: string) => void
  onInsertToPage: (text: string) => Promise<void>
  onClose: () => void
}

const STORAGE_KEY = 'topia-ai-sessions-v1'
const MAX_TABS = 3
const MAX_HISTORY = 24

const EFFORT_OPTIONS: readonly { id: AiReasoningEffort; zh: string; en: string }[] = [
  { id: 'off', zh: '关闭', en: 'Off' },
  { id: 'low', zh: '低', en: 'Low' },
  { id: 'medium', zh: '中', en: 'Medium' },
  { id: 'high', zh: '高', en: 'High' }
]

function createEmptyTab(): ChatTabSession {
  return {
    id: crypto.randomUUID(),
    title: '',
    messages: [],
    input: '',
    attachedPages: [],
    includeCurrentPage: true,
    lastUsageTokens: null,
    updatedAt: Date.now()
  }
}

function loadPersistedSessions(key: string): PersistedAiSessions {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAiSessions>
      if (Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
        const tabs = parsed.tabs.slice(0, MAX_TABS)
        const activeTabId =
          typeof parsed.activeTabId === 'string' && tabs.some((tab) => tab.id === parsed.activeTabId)
            ? parsed.activeTabId
            : tabs[0].id
        const history = Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : []
        for (const tab of tabs) {
          tab.messages = tab.messages.map(turn => turn.pending ? { ...turn, pending: false, interrupted: true, notice: undefined } : turn)
        }
        return { tabs, activeTabId, history }
      }
    }
  } catch {
    // Fallback to fresh session
  }
  const initial = createEmptyTab()
  return { tabs: [initial], activeTabId: initial.id, history: [] }
}

function estimateTokens(text: string): number {
  if (!text) return 0
  const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
  const rest = text.length - cjk
  return Math.ceil(cjk * 1.4 + rest / 3.8)
}

function flattenPages(nodes: PageTreeNode[], prefix = '', acc: AttachedPage[] = []): AttachedPage[] {
  for (const node of nodes) {
    const title = node.title || 'Untitled'
    const path = prefix ? `${prefix}/${title}` : title
    acc.push({ id: node.id, title, path, hasChildren: node.children.length > 0 })
    if (node.children.length > 0) flattenPages(node.children, path, acc)
  }
  return acc
}

function extractSubtreeText(subtree: BlockSubtree, maxChars = 2200): string {
  const root = subtree.root
  if (!root || !root.alive) return ''
  const lines: string[] = []
  const visited = new Set<string>([root.id])
  let total = 0
  const walk = (id: string) => {
    if (visited.has(id) || total >= maxChars) return
    const block = subtree.blocks[id]
    if (!block || !block.alive || block.type === 'page' || block.type === 'collection_view_page') return
    visited.add(id)
    const text = richTextToPlainText(block.properties.title).trim()
    if (text) {
      lines.push(text)
      total += text.length
    }
    for (const cid of block.content) walk(cid)
  }
  for (const cid of root.content) walk(cid)
  return lines.join('\n').slice(0, maxChars)
}

function TopiaAiMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className="shrink-0" aria-hidden>
      <defs>
        <linearGradient id="topia-ai-mark-grad" x1="3" y1="3" x2="17" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F29173" />
          <stop offset="100%" stopColor="#D15B45" />
        </linearGradient>
      </defs>
      <path
        d="M8.8 2.8C9.6 7.1 11.7 9.2 16 10C11.7 10.8 9.6 12.9 8.8 17.2C8 12.9 5.9 10.8 1.6 10C5.9 9.2 8 7.1 8.8 2.8Z"
        fill="url(#topia-ai-mark-grad)"
      />
      <path
        d="M15.6 2C15.9 3.5 16.7 4.3 18.2 4.6C16.7 4.9 15.9 5.7 15.6 7.2C15.3 5.7 14.5 4.9 13 4.6C14.5 4.3 15.3 3.5 15.6 2Z"
        fill="#E88469"
        fillOpacity="0.88"
      />
    </svg>
  )
}

function formatCompactTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens)
  const k = tokens / 1000
  return k >= 10 ? `${Math.round(k)}k` : `${Number(k.toFixed(1))}k`
}

function changeSummary(calls: AiToolCallRecord[], t: ReturnType<typeof useUiText>) {
  const count = new Set(calls.flatMap(call => call.changedBlocks?.map(block => block.id) ?? [])).size
  if (count) return ' · ' + t(`已修改 ${count} 个块`, `${count} blocks changed`)
  return calls.some(call => call.saved) ? ' · ' + t('已保存修改', 'Changes saved') : ''
}

function formatShortTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function AiSidebarDrawer({
  workspacePath,
  currentPageId,
  currentPageTitle,
  currentPageText,
  onNavigatePage,
  onInsertToPage,
  onClose
}: AiSidebarDrawerProps) {
  const t = useUiText()
  const [width, setWidth] = useState(400)
  const [aiConfig, setAiConfig] = useState<AiConfig | null>(null)
  const [activeModel, setActiveModel] = useState('')
  const [effort, setEffort] = useState<AiReasoningEffort>('medium')
  const [fastMode, setFastMode] = useState(false)
  const [allowEdit, setAllowEdit] = useState(true)
  const [searchWorkspace, setSearchWorkspace] = useState(true)

  const storageKey = STORAGE_KEY + ':' + workspacePath
  const requests = useRef(new Map<string, { id: string; stopped: boolean }>())
  const [sessionState, setSessionState] = useState<PersistedAiSessions>(() => loadPersistedSessions(storageKey))
  const [loadingTabIds, setLoadingTabIds] = useState<Record<string, boolean>>({})
  const [allPages, setAllPages] = useState<AttachedPage[]>([])
  const [activePopover, setActivePopover] = useState<'none' | 'mention' | 'model' | 'context' | 'history'>(
    'none'
  )
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionIndex, setMentionIndex] = useState(0)
  const [fetchingModels, setFetchingModels] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [insertedId, setInsertedId] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const footerRef = useRef<HTMLDivElement>(null)

  const { tabs, activeTabId, history } = sessionState
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  )
  const loading = Boolean(loadingTabIds[activeTab.id])

  // Persist completed turns immediately; checkpoint a streaming transcript at most once per second.
  const latestSession = useRef(sessionState)
  const checkpoint = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const persist = useCallback(() => {
    clearTimeout(checkpoint.current)
    checkpoint.current = undefined
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(latestSession.current))
    } catch {
      // Device storage may be full.
    }
  }, [storageKey])
  useEffect(() => {
    latestSession.current = sessionState
    if (!requests.current.size) persist()
    else checkpoint.current ??= setTimeout(persist, 1000)
  }, [sessionState, persist])
  useEffect(() => {
    window.addEventListener('pagehide', persist)
    return () => {
      window.removeEventListener('pagehide', persist)
      persist()
    }
  }, [persist])

  useEffect(() => {
    const pending = requests.current
    return () => {
      for (const request of pending.values()) {
        request.stopped = true
        void window.topia.stopAi(request.id)
      }
    }
  }, [])

  const headerRef = useRef<HTMLDivElement>(null)
  // Close popovers on outside click
  useEffect(() => {
    if (activePopover === 'none') return
    const handlePointerDown = (event: MouseEvent) => {
      if (footerRef.current && !footerRef.current.contains(event.target as Node) && !headerRef.current?.contains(event.target as Node)) {
        setActivePopover('none')
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    return () => window.removeEventListener('mousedown', handlePointerDown)
  }, [activePopover])

  // Load AI config & page tree + stay synced when Settings → AI saves
  useEffect(() => {
    void window.topia
      .getAiConfig()
      .then((cfg) => {
        setAiConfig(cfg)
        setActiveModel(cfg.model)
        setEffort(cfg.reasoningEffort ?? 'medium')
      })
      .catch(() => {})
    void window.topia
      .getPageTree()
      .then((tree) => setAllPages(flattenPages(tree)))
      .catch(() => {})

    const handleConfigUpdated = (event: Event) => {
      const cfg = (event as CustomEvent<AiConfig>).detail
      if (!cfg) return
      setAiConfig(cfg)
      setActiveModel(cfg.model)
      setEffort(cfg.reasoningEffort ?? 'medium')
    }
    window.addEventListener('topia-ai-config-updated', handleConfigUpdated)
    return () => window.removeEventListener('topia-ai-config-updated', handleConfigUpdated)
  }, [])

  // Refresh page list whenever @mention opens
  useEffect(() => {
    if (activePopover !== 'mention') return
    void window.topia
      .getPageTree()
      .then((tree) => setAllPages(flattenPages(tree)))
      .catch(() => {})
  }, [activePopover])

  const followOutput = useRef(true)
  useEffect(() => { followOutput.current = true }, [activeTab.id, activeTab.messages.length])
  useEffect(() => {
    const el = scrollRef.current
    if (el && followOutput.current) el.scrollTop = el.scrollHeight
  }, [activeTab.id, activeTab.messages])

  const updateTabById = useCallback((tabId: string, updater: (tab: ChatTabSession) => ChatTabSession) => {
    setSessionState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => (tab.id === tabId ? updater(tab) : tab))
    }))
  }, [])

  const archiveTabMessages = useCallback((tab: ChatTabSession, prevHistory: SavedConversation[]): SavedConversation[] => {
    if (tab.messages.length === 0) return prevHistory
    const firstUser = tab.messages.find((m) => m.role === 'user')?.content ?? ''
    const title = (tab.title || firstUser || 'Untitled chat').slice(0, 48)
    const entry: SavedConversation = {
      id: tab.id,
      title,
      messages: tab.messages,
      attachedPages: tab.attachedPages,
      lastUsageTokens: tab.lastUsageTokens,
      updatedAt: Date.now()
    }
    return [entry, ...prevHistory.filter((item) => item.id !== entry.id)].slice(0, MAX_HISTORY)
  }, [])

  function handleNewTab() {
    if (tabs.length >= MAX_TABS) return
    const next = createEmptyTab()
    setSessionState((prev) => ({
      ...prev,
      tabs: [...prev.tabs, next],
      activeTabId: next.id
    }))
    setActivePopover('none')
    setTimeout(() => textareaRef.current?.focus(), 0)
  }

  function handleNewChatInActiveTab() {
    if (requests.current.has(activeTab.id)) return
    const fresh = createEmptyTab()
    setSessionState((prev) => {
      const current = prev.tabs.find((tab) => tab.id === prev.activeTabId) ?? prev.tabs[0]
      const nextHistory = archiveTabMessages(current, prev.history)
      return {
        tabs: prev.tabs.map((tab) => (tab.id === current.id ? fresh : tab)),
        activeTabId: fresh.id,
        history: nextHistory
      }
    })
    setActivePopover('none')
    setTimeout(() => textareaRef.current?.focus(), 0)
  }

  function handleCloseTab(tabId: string) {
    if (requests.current.has(tabId)) return
    if (tabs.length <= 1) {
      handleNewChatInActiveTab()
      return
    }
    setSessionState((prev) => {
      const target = prev.tabs.find((tab) => tab.id === tabId)
      const nextHistory = target ? archiveTabMessages(target, prev.history) : prev.history
      const remaining = prev.tabs.filter((tab) => tab.id !== tabId)
      const nextActive = prev.activeTabId === tabId ? remaining[remaining.length - 1].id : prev.activeTabId
      return {
        tabs: remaining,
        activeTabId: nextActive,
        history: nextHistory
      }
    })
  }

  function handleRestoreHistory(entry: SavedConversation) {
    if (requests.current.has(activeTab.id)) return
    setSessionState((prev) => {
      const current = prev.tabs.find((tab) => tab.id === prev.activeTabId) ?? prev.tabs[0]
      const nextHistory = archiveTabMessages(current, prev.history).filter((item) => item.id !== entry.id)
      const restored: ChatTabSession = {
        id: entry.id,
        title: entry.title,
        messages: entry.messages,
        input: '',
        attachedPages: entry.attachedPages ?? [],
        includeCurrentPage: true,
        lastUsageTokens: entry.lastUsageTokens ?? null,
        updatedAt: Date.now()
      }
      return {
        tabs: prev.tabs.map((tab) => (tab.id === current.id ? restored : tab)),
        activeTabId: restored.id,
        history: nextHistory
      }
    })
    setActivePopover('none')
  }

  function handleDeleteHistory(id: string) {
    setSessionState((prev) => ({
      ...prev,
      history: prev.history.filter((item) => item.id !== id)
    }))
  }

  const filteredMentionPages = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase()
    const attachedIds = new Set(activeTab.attachedPages.map((p) => p.id))
    return allPages
      .filter((p) => {
        if (attachedIds.has(p.id)) return false
        if (p.id === currentPageId && activeTab.includeCurrentPage) return false
        if (!q) return true
        return p.title.toLowerCase().includes(q) || (p.path ?? '').toLowerCase().includes(q)
      })
      .slice(0, 10)
  }, [allPages, activeTab.attachedPages, activeTab.includeCurrentPage, currentPageId, mentionQuery])

  useEffect(() => {
    setMentionIndex(0)
  }, [mentionQuery, filteredMentionPages.length])

  const contextStats = useMemo(() => {
    const contextWindow = aiConfig?.contextWindow ?? 64_000
    const isFreshEmptyTab =
      activeTab.messages.length === 0 && activeTab.attachedPages.length === 0 && !activeTab.input.trim()
    if (isFreshEmptyTab) {
      return {
        contextWindow,
        pageTokens: 0,
        historyTokens: 0,
        attachedEst: 0,
        displayedTokens: 0,
        percent: 0
      }
    }
    const pageTokens = activeTab.includeCurrentPage ? estimateTokens(currentPageText.slice(0, 3500)) : 0
    const historyTokens = activeTab.messages.slice(-8).reduce((sum, m) => sum + estimateTokens(m.content), 0)
    const draftTokens = estimateTokens(activeTab.input)
    const attachedEst = activeTab.attachedPages.length * 450
    const estimatedTotal = pageTokens + historyTokens + draftTokens + attachedEst + 120
    const displayedTokens =
      activeTab.messages.length > 0 && activeTab.lastUsageTokens
        ? Math.max(activeTab.lastUsageTokens, estimatedTotal)
        : estimatedTotal
    const percent = Math.min(100, Math.round((displayedTokens / contextWindow) * 100))
    return {
      contextWindow,
      pageTokens,
      historyTokens,
      attachedEst,
      displayedTokens,
      percent
    }
  }, [
    aiConfig?.contextWindow,
    activeTab.id,
    activeTab.includeCurrentPage,
    currentPageText,
    activeTab.messages,
    activeTab.input,
    activeTab.attachedPages.length,
    activeTab.lastUsageTokens
  ])

  const availableModels = useMemo(() => {
    const set = new Set<string>()
    if (activeModel) set.add(activeModel)
    for (const m of aiConfig?.models ?? []) {
      if (m.trim()) set.add(m.trim())
    }
    return [...set]
  }, [activeModel, aiConfig?.models])

  const pageTitleMap = useMemo(() => {
    const map = new Map<string, string>()
    if (currentPageId && currentPageTitle) {
      map.set(currentPageTitle.trim().toLowerCase(), currentPageId)
    }
    for (const p of allPages) {
      if (p.title.trim()) map.set(p.title.trim().toLowerCase(), p.id)
      if (p.path?.trim()) map.set(p.path.trim().toLowerCase(), p.id)
    }
    return map
  }, [allPages, currentPageId, currentPageTitle])

  const handleResizeStart = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault()
      const startX = event.clientX
      const startWidth = width
      const onMove = (moveEvent: MouseEvent) => {
        const delta = startX - moveEvent.clientX
        setWidth(Math.min(580, Math.max(320, startWidth + delta)))
      }
      const onUp = () => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [width]
  )

  async function handleSelectModel(model: string) {
    setActiveModel(model)
    setActivePopover('none')
    if (aiConfig) {
      const updated = await window.topia.saveAiConfig({ ...aiConfig, model }).catch(() => null)
      if (updated) setAiConfig(updated)
    }
  }

  async function handleSelectEffort(next: AiReasoningEffort) {
    setEffort(next)
    if (next !== 'off') setFastMode(false)
    setActivePopover('none')
    if (aiConfig) {
      const updated = await window.topia.saveAiConfig({ ...aiConfig, reasoningEffort: next }).catch(() => null)
      if (updated) setAiConfig(updated)
    }
  }

  async function handleRefreshModels() {
    if (!aiConfig || fetchingModels) return
    setFetchingModels(true)
    try {
      const models = await window.topia.fetchAiModels(aiConfig)
      const updated = await window.topia.saveAiConfig({ ...aiConfig, models })
      setAiConfig(updated)
    } catch {
      // Ignore fetch errors in quick switcher
    } finally {
      setFetchingModels(false)
    }
  }

  function handleAttachPage(page: AttachedPage) {
    updateTabById(activeTab.id, (tab) => {
      const stripped = tab.input.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(' ') ? ' ' : ''))
      if (page.id === currentPageId) {
        return { ...tab, includeCurrentPage: true, input: stripped }
      }
      const already = tab.attachedPages.some((p) => p.id === page.id)
      return {
        ...tab,
        attachedPages: already ? tab.attachedPages : [...tab.attachedPages, page],
        input: stripped
      }
    })
    setActivePopover('none')
    setMentionQuery('')
    setTimeout(() => textareaRef.current?.focus(), 0)
  }

  function handleInputChange(value: string) {
    updateTabById(activeTab.id, (tab) => ({ ...tab, input: value }))
    const match = /(?:^|\s)@([^\s@]*)$/.exec(value)
    if (match) {
      setActivePopover('mention')
      setMentionQuery(match[1] ?? '')
    } else if (activePopover === 'mention') {
      setActivePopover('none')
      setMentionQuery('')
    }
  }

  async function sendQuestion(questionText?: string) {
    const targetTab = activeTab
    const text = (questionText ?? targetTab.input).trim()
    if (!text || requests.current.has(targetTab.id)) return
    const request = { id: crypto.randomUUID(), stopped: false }
    requests.current.set(targetTab.id, request)
    const assistant: SidebarChatTurn = { id: request.id, role: 'assistant', content: '', pending: true }
    const patch = (update: (turn: SidebarChatTurn) => SidebarChatTurn) =>
      updateTabById(targetTab.id, tab => ({ ...tab, messages: tab.messages.map(turn => turn.id === request.id ? update(turn) : turn) }))
    let buffer = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      clearTimeout(timer)
      timer = undefined
      const text = buffer
      buffer = ''
      if (text) patch(turn => ({ ...turn, content: turn.content + text, notice: undefined }))
    }
    const status = (notice: string) => patch(turn => ({ ...turn, notice }))
    const onProgress = (id: string, progress: AiProgress) => {
      if (id !== request.id) return
      if (progress.type === 'text') {
        buffer += progress.text
        timer ??= setTimeout(flush, 50)
      } else if (progress.type === 'tool-end') {
        const record = progress.record
        if (record.ok && record.name === 'write_css_snippet') window.dispatchEvent(new CustomEvent('topia-css-snippets-updated'))
        if (record.ok && record.name === 'update_workspace_style') window.dispatchEvent(new CustomEvent('topia:workspace-style-updated'))
        flush()
        patch(turn => ({ ...turn, toolCalls: [...(turn.toolCalls ?? []), progress.record], notice: t('正在整理结果…', 'Preparing response…') }))
      } else if (progress.type === 'thinking') status(t('正在思考…', 'Thinking…'))
      else status(t('正在执行', 'Running') + ' ' + progress.name)
    }
    let unsubscribe: (() => void) | undefined

    const userTurn: SidebarChatTurn = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text
    }

    updateTabById(targetTab.id, (tab) => ({
      ...tab,
      title: tab.title || text.slice(0, 48),
      messages: [...tab.messages, userTurn, { ...assistant, notice: t('正在准备上下文…', 'Preparing context…') }],
      input: '',
      updatedAt: Date.now()
    }))
    setActivePopover('none')
    setLoadingTabIds((prev) => ({ ...prev, [targetTab.id]: true }))

    try {
      if (!window.topia.onAiProgress) throw new Error(t('请重启 Topia 以启用新版 AI 服务。', 'Restart Topia to load the updated AI service.'))
      unsubscribe = window.topia.onAiProgress(onProgress)
      const contextSections: string[] = []
      const sources: AiSidebarSource[] = []
      const includedIds = new Set<string>()
      const pageCharLimit = fastMode ? 1800 : 3500

      if (targetTab.includeCurrentPage) {
        includedIds.add(currentPageId)
        sources.push({ pageId: currentPageId, title: currentPageTitle || 'Untitled' })
        contextSections.push(
          `[Current Page: ${currentPageTitle || 'Untitled'} | id: ${currentPageId}]\n${currentPageText.slice(0, pageCharLimit)}`
        )
      }

      for (const attached of targetTab.attachedPages) {
        if (includedIds.has(attached.id)) continue
        const sub = await window.topia.getBlockSubtree(attached.id)
        if (!sub) continue
        includedIds.add(attached.id)
        sources.push({ pageId: attached.id, title: attached.title })
        contextSections.push(
          `[Mentioned Page: ${attached.path ?? attached.title} | id: ${attached.id}]\n${extractSubtreeText(sub, fastMode ? 1200 : 2200)}`
        )
      }

      const systemPrompt = fastMode
        ? 'You are Topia AI in Fast mode. Be concise, direct, and reply in the same language as the user. When mentioning a workspace page, cite it inline as [Page Title](topia://page/<id>) using its exact id from context.'
        : [
            'You are Topia AI, a calm, insightful knowledge-base agent inside Topia (桃源) with built-in MCP workspace tools.',
            allowEdit
              ? 'Use the available workspace tools for requested edits. Read the affected blocks or database schema first. Prefer edit_blocks for targeted changes, and use replace_page_content for a requested full rewrite.'
              : 'You are currently in Read-Only mode (only read/search tools are enabled). If the user asks to edit pages, explain that Read-Only mode is active and they can turn on Edit mode at the bottom-right.',
            searchWorkspace ? 'Search the workspace only when needed. Read relevant pages with MCP when the supplied excerpt is incomplete.' :
              'Limit sources to the current and explicitly attached pages.',
            'Answer clearly in the same language as the user, grounded in the provided workspace context and tool results.',
            'Use clean Markdown (headings, bullet lists, bold, code blocks) when helpful.',
            'Whenever you mention or cite any workspace page, write it inline as a clickable Markdown link [Page Title](topia://page/<id>) using the exact id from the provided context (never print raw IDs in plain text).'
          ].join(' ')

      const historyPayload: AiChatMessage[] = targetTab.messages.filter(m => m.content && !m.error).slice(fastMode ? -4 : -8).map((m) => ({
        role: m.role,
        content: m.content
      }))

      const userPayload =
        contextSections.length > 0
          ? `Workspace context:\n${contextSections.join('\n\n---\n\n')}\n\nUser request:\n${text}`
          : text

      if (request.stopped) return
      status(t('等待模型响应…', 'Waiting for model…'))
      const res = await window.topia.aiComplete({
        requestId: request.id,
        workspacePath,
        model: activeModel || undefined,
        reasoningEffort: fastMode ? 'off' : effort,
        maxTokens: fastMode ? 600 : undefined,
        enableTools: !fastMode,
        allowEdit,
        messages: [
          { role: 'system', content: systemPrompt },
          ...historyPayload,
          { role: 'user', content: userPayload }
        ]
      })

      flush()
      updateTabById(targetTab.id, tab => ({
        ...tab, lastUsageTokens: res.usage?.totalTokens ?? tab.lastUsageTokens,
        messages: tab.messages.map(turn => turn.id === request.id ? {
          ...turn, content: res.content, model: res.model, toolCalls: res.toolCalls,
          pending: false, notice: undefined, sources: sources.filter(source => res.content.includes('topia://page/' + source.pageId))
        } : turn)
      }))
    } catch (cause) {
      flush()
      if (!request.stopped) patch(turn => ({ ...turn, pending: false, notice: cause instanceof Error ? cause.message : String(cause) }))
    } finally {
      unsubscribe?.()
      flush()
      if (request.stopped) patch(turn => ({ ...turn, pending: false, interrupted: true, notice: undefined }))
      requests.current.delete(targetTab.id)
      setLoadingTabIds((prev) => {
        const next = { ...prev }
        delete next[targetTab.id]
        return next
      })
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (activePopover === 'mention' && filteredMentionPages.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMentionIndex((i) => (i + 1) % filteredMentionPages.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setMentionIndex((i) => (i - 1 + filteredMentionPages.length) % filteredMentionPages.length)
        return
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.nativeEvent.isComposing) {
        event.preventDefault()
        const picked = filteredMentionPages[mentionIndex] ?? filteredMentionPages[0]
        if (picked) handleAttachPage(picked)
        return
      }
    }

    if (event.key === 'Escape' && activePopover !== 'none') {
      event.stopPropagation()
      setActivePopover('none')
      return
    }

    if (!loading && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void sendQuestion()
    }
  }

  const starterPrompts = [
    t('总结当前页面的核心要点', 'Summarize key points of this page'),
    t('从当前页面提取可执行的待办清单', 'Extract actionable to-dos from this page'),
    t('结合我的知识库，帮我梳理这个主题的思路', 'Brainstorm this topic using my workspace notes')
  ]

  const hasContextChips = activeTab.includeCurrentPage || activeTab.attachedPages.length > 0

  return (
    <aside
      aria-label={t('Topia AI 侧边栏', 'Topia AI Sidebar')}
      data-ai-sidebar=""
      style={{ width }}
      className="relative flex shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      {/* Left drag resize handle */}
      <div
        onMouseDown={handleResizeStart}
        title={t('拖拽调整宽度', 'Drag to resize')}
        className="absolute top-0 bottom-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-[var(--accent-blue)]/25"
      />

      {/* Top Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          <TopiaAiMark size={16} />
          <span>Topia AI</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title={t('关闭 AI 侧边栏', 'Close AI sidebar')}
          className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X size={14} />
        </button>
      </div>

      <div ref={headerRef} className="relative shrink-0 border-b border-[var(--border-subtle)] px-3 py-1.5">
        {/* Conversation History Popover (Claudian SESSIONS style) */}
        {activePopover === 'history' && (
          <div className="absolute right-3 top-full left-3 z-30 mb-1.5 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-xl">
            <div className="border-b border-[var(--border-subtle)] px-3 py-2 text-[10.5px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              {t('会话记录 · SESSIONS', 'SESSIONS')}
            </div>
            <div className="max-h-[280px] divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {/* Currently open non-empty tabs */}
              {tabs.map((tab, idx) => {
                if (tab.messages.length === 0) return null
                const isCurrent = tab.id === activeTab.id
                return (
                  <button
                    key={`open-${tab.id}`}
                    type="button"
                    onClick={() => {
                      setSessionState((prev) => ({ ...prev, activeTabId: tab.id }))
                      setActivePopover('none')
                    }}
                    className={`flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors ${
                      isCurrent
                        ? 'border-l-2 border-l-[var(--accent-blue)] bg-[var(--bg-active)]/70'
                        : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <MessageSquare
                      size={14}
                      className={`mt-0.5 shrink-0 ${isCurrent ? 'text-[var(--accent-blue)]' : 'text-[var(--text-muted)]'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                        {tab.title || tab.messages[0]?.content || t('当前对话', 'Current chat')}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {t(`已在窗口 ${idx + 1} 打开`, `Open in tab ${idx + 1}`)}
                      </div>
                    </div>
                  </button>
                )
              })}

              {/* Saved history sessions */}
              {history.map((item) => (
                <div
                  key={item.id}
                  className="group flex items-start justify-between gap-2 px-3 py-2 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => handleRestoreHistory(item)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <MessageSquare size={14} className="mt-0.5 shrink-0 text-[var(--text-muted)]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">{item.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">{formatShortTime(item.updatedAt)}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteHistory(item.id)}
                    title={t('删除记录', 'Delete')}
                    className="mt-0.5 rounded p-1 text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--accent-red)] group-hover:opacity-100"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}

              {tabs.every((tab) => tab.messages.length === 0) && history.length === 0 && (
                <div className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
                  {t('暂无历史会话', 'No sessions yet')}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Open conversations */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {tabs.map((tab, idx) => {
              const isCurrent = tab.id === activeTab.id
              const isTabBusy = Boolean(loadingTabIds[tab.id])
              return (
                <div key={tab.id} className="group relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setSessionState((prev) => ({ ...prev, activeTabId: tab.id }))
                      setActivePopover('none')
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      if (tabs.length > 1) handleCloseTab(tab.id)
                    }}
                    title={tab.title || t(`对话窗口 ${idx + 1}`, `Chat tab ${idx + 1}`)}
                    className={`flex h-6 min-w-[24px] items-center justify-center rounded-md border px-1.5 text-[11.5px] font-medium tabular-nums transition-colors ${
                      isCurrent
                        ? 'border-[var(--accent-blue)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-xs'
                        : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="max-w-[80px] truncate">{tab.title || t(`对话 ${idx + 1}`, `Chat ${idx + 1}`)}</span>
                    {isTabBusy && <span className="ml-1 h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-blue)]" />}
                  </button>
                  {tabs.length > 1 && isCurrent && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleCloseTab(tab.id)
                      }}
                      title={t('关闭此标签（会归档到历史）', 'Close tab (saved to history)')}
                      className="ml-0.5 flex h-4 w-4 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100"
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setSearchWorkspace((v) => !v)}
              title={
                searchWorkspace
                  ? t('允许按需搜索工作区', 'Search workspace when needed')
                  : t('已关闭全库检索（仅用当前页与 @引用）', 'Workspace search off')
              }
              className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                searchWorkspace && !fastMode
                  ? 'bg-[var(--accent-blue)]/12 text-[var(--accent-blue)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Search size={13} />
            </button>

            <button
              type="button"
              disabled={tabs.length >= MAX_TABS}
              onClick={handleNewTab}
              title={
                tabs.length >= MAX_TABS
                  ? t('最多同时打开 3 个对话窗口', 'Maximum 3 tabs open')
                  : t('新建对话标签页（最多 3 个）', 'New tab (max 3)')
              }
              className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <SquarePlus size={14} />
            </button>

            <button
              type="button"
              disabled={loading} onClick={handleNewChatInActiveTab}
              title={t('当前窗口新建对话（原对话自动存入历史）', 'New chat (archives current to history)')}
              className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <SquarePen size={13.5} />
            </button>

            <button
              type="button"
              onClick={() => setActivePopover((cur) => (cur === 'history' ? 'none' : 'history'))}
              title={t('历史对话记录', 'Conversation history')}
              className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                activePopover === 'history'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <History size={14} />
            </button>
          </div>
        </div>

      </div>
      {/* Chat Body or Serene Empty State */}
      <div ref={scrollRef} onScroll={event => {
        const el = event.currentTarget
        followOutput.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40
      }} className="topia-scroller flex-1 overflow-y-auto px-4 py-4">
        {activeTab.messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-1 font-serif text-[22px] font-medium tracking-tight text-[var(--text-primary)]">
              Topia AI
            </div>
            <p className="mb-6 font-serif text-[15px] text-[var(--text-secondary)]">
              {t('泡杯茶，聊聊你的桃源知识库？', 'Coffee and Topia time?')}
            </p>
            <div className="w-full max-w-[310px] space-y-1.5">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendQuestion(prompt)}
                  className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-left text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-blue)]/45 hover:text-[var(--text-primary)]"
                >
                  <Sparkles size={12} className="shrink-0 text-[var(--accent-blue)]" />
                  <span className="truncate">{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {activeTab.messages.map((turn) => (
              <div key={turn.id} className={turn.role === 'user' ? 'flex justify-end' : 'space-y-1.5'}>
                {turn.role === 'user' ? (
                  <div className="max-w-[88%] rounded-2xl rounded-tr-sm bg-[var(--bg-active)] px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)] selectable-text">
                    {turn.content}
                  </div>
                ) : (
                  <div
                    className={`py-1 text-[13px] leading-relaxed selectable-text ${
                      turn.error
                        ? 'border-[var(--accent-red)]/35 bg-[var(--accent-red)]/5 whitespace-pre-wrap text-[var(--accent-red)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {/* Collapsible Reasoning / Thinking Process */}
                    {turn.reasoning && (
                      <details className="mb-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)]">
                        <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--text-secondary)] select-none">
                          <Brain size={12} className="text-[var(--accent-blue)]" />
                          <span>{t('思考过程', 'Thinking process')}</span>
                        </summary>
                        <div className="mt-1.5 border-t border-[var(--border-subtle)] pt-1.5 leading-relaxed whitespace-pre-wrap text-[var(--text-muted)]">
                          {turn.reasoning}
                        </div>
                      </details>
                    )}

                    {/* Executed MCP Tool Calls */}
                    {turn.toolCalls && turn.toolCalls.length > 0 && (
                      <details className="mb-2 text-xs text-[var(--text-secondary)]">
                        <summary className="cursor-pointer">
                          {t(`已执行 ${turn.toolCalls.length} 步`, `${turn.toolCalls.length} steps`)}
                          {changeSummary(turn.toolCalls, t)}
                        </summary>
                        <ol className="mt-1 space-y-1 pl-4">
                          {turn.toolCalls.map((call, index) => <li key={index}>
                            <span className={call.ok ? '' : 'text-[var(--accent-red)]'}>{call.summary}</span>
                            {call.changedBlocks?.map(block => <div key={block.id}>
                              <button type="button" disabled={!block.pageId} className="max-w-full truncate underline"
                                onClick={() => block.pageId && onNavigatePage(block.pageId, block.id)}>{block.title}</button>
                            </div>)}
                          </li>)}
                        </ol>
                      </details>
                    )}

                    {turn.error ? (
                      <div>{turn.content}</div>
                    ) : (
                      <AiMarkdown content={turn.content} onNavigatePage={onNavigatePage} pageTitleMap={pageTitleMap} />
                    )}

                    {(turn.notice || turn.interrupted) && <p role="status" className="mt-1 text-xs text-[var(--text-secondary)]">{turn.interrupted ? t('已停止', 'Stopped') : turn.notice}</p>}
                    {/* Clickable Cited Sources */}
                    {turn.sources && turn.sources.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                        {turn.sources.map((src) => (
                          <button
                            key={src.pageId}
                            type="button"
                            onClick={() => onNavigatePage(src.pageId)}
                            className="inline-flex max-w-[160px] items-center gap-1 rounded-md bg-[var(--bg-sidebar)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          >
                            <FileText size={10} className="shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Insert / Copy actions */}
                    {!turn.error && turn.content && (
                      <div className="mt-2 flex items-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                        <button
                          type="button"
                          onClick={() => {
                            void onInsertToPage(turn.content).then(() => {
                              setInsertedId(turn.id)
                              setTimeout(() => setInsertedId((cur) => (cur === turn.id ? null : cur)), 1600)
                            })
                          }}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          {insertedId === turn.id ? (
                            <Check size={11} className="text-emerald-600" />
                          ) : (
                            <ArrowDownToLine size={11} />
                          )}
                          <span>{insertedId === turn.id ? t('已插入', 'Inserted') : t('插入当前页', 'Insert')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(turn.content).then(() => {
                              setCopiedId(turn.id)
                              setTimeout(() => setCopiedId((cur) => (cur === turn.id ? null : cur)), 1500)
                            })
                          }}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          {copiedId === turn.id ? (
                            <Check size={11} className="text-emerald-600" />
                          ) : (
                            <Copy size={11} />
                          )}
                          <span>{copiedId === turn.id ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}


          </div>
        )}
      </div>

      {/* Composer */}
      <div ref={footerRef} className="relative shrink-0 px-3 pt-1.5 pb-3">
        {/* @mention Page Dropdown (Claudian style, hierarchical paths + keyboard nav) */}
        {activePopover === 'mention' && (
          <div className="absolute right-3 bottom-full left-3 z-30 mb-1 max-h-[240px] overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-xl">
            {filteredMentionPages.length === 0 ? (
              <div className="px-3 py-2.5 text-center text-xs text-[var(--text-muted)]">
                {t('没有匹配的页面', 'No matching pages')}
              </div>
            ) : (
              filteredMentionPages.map((p, idx) => {
                const highlighted = idx === mentionIndex
                return (
                  <button
                    key={p.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      handleAttachPage(p)
                    }}
                    onMouseEnter={() => setMentionIndex(idx)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                      highlighted
                        ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {p.hasChildren ? (
                      <Folder size={13} className="shrink-0 text-[var(--text-muted)]" />
                    ) : (
                      <FileText size={13} className="shrink-0 text-[var(--text-muted)]" />
                    )}
                    <span className="truncate">{p.path ?? p.title}</span>
                  </button>
                )
              })
            )}
          </div>
        )}

        {/* Claudian-style Input Box: Attached Chips inside top + Textarea + Bottom Control Bar */}
        <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 pt-2.5 pb-2 shadow-sm focus-within:border-[var(--accent-blue)]">
          {/* Attached Context Chips inside Composer */}
          {hasContextChips && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {activeTab.includeCurrentPage && (
                <span className="inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 px-2.5 py-0.5 text-[11.5px] text-[var(--text-primary)]">
                  <FileText size={11} className="shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate">{currentPageTitle || t('当前页', 'Current page')}</span>
                  <button
                    type="button"
                    onClick={() => updateTabById(activeTab.id, (tab) => ({ ...tab, includeCurrentPage: false }))}
                    title={t('移除当前页上下文', 'Detach current page')}
                    className="shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X size={11} />
                  </button>
                </span>
              )}
              {activeTab.attachedPages.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 px-2.5 py-0.5 text-[11.5px] text-[var(--text-primary)]"
                >
                  {p.hasChildren ? (
                    <Folder size={11} className="shrink-0 text-[var(--text-muted)]" />
                  ) : (
                    <FileText size={11} className="shrink-0 text-[var(--text-muted)]" />
                  )}
                  <span className="truncate">{p.title}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateTabById(activeTab.id, (tab) => ({
                        ...tab,
                        attachedPages: tab.attachedPages.filter((item) => item.id !== p.id)
                      }))
                    }
                    className="shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={2}
            value={activeTab.input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('提问、输入 @ 引用任意页面，或让 AI 整理当前笔记…', 'Ask anything, type @ to mention pages…')}
            className="w-full max-h-40 resize-none [field-sizing:content] bg-transparent text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {/* Model, response options, permissions and send/stop */}
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-[12px]">
              {/* Model Switcher + Anchored Menu */}
              <div className="relative">
                {activePopover === 'model' && (
                  <div className="absolute bottom-full left-0 z-30 mb-2 min-w-[175px] max-w-[240px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-lg">
                    <div className="max-h-[200px] space-y-0.5 overflow-y-auto">
                      {availableModels.map((m) => {
                        const selected = m === activeModel
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => void handleSelectModel(m)}
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                              selected
                                ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <AiVendorIcon model={m} baseUrl={aiConfig?.baseUrl} size={14} />
                            <span className="truncate">{m}</span>
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
                      <button
                        type="button"
                        disabled={fetchingModels}
                        onClick={() => void handleRefreshModels()}
                        className="flex w-full items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <RefreshCw size={10} className={fetchingModels ? 'animate-spin' : ''} />
                        <span>{fetchingModels ? t('刷新中…', 'Refreshing…') : t('刷新可用模型', 'Refresh models')}</span>
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setActivePopover((cur) => (cur === 'model' ? 'none' : 'model'))}
                  title={activeModel || t('切换模型', 'Switch model')}
                  className="inline-flex max-w-[140px] items-center gap-1.5 rounded-md px-1 py-0.5 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <AiVendorIcon model={activeModel} baseUrl={aiConfig?.baseUrl} size={14} />
                  <span className="truncate">{activeModel || t('未配置', 'No model')}</span>
                </button>
              </div>

              <div className="relative shrink-0">
                <button type="button" aria-expanded={activePopover === 'context'} title={t('回复选项', 'Response options')}
                  onClick={() => setActivePopover(activePopover === 'context' ? 'none' : 'context')}
                  className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><SlidersHorizontal size={15} /></button>
                {activePopover === 'context' && <div className="absolute bottom-full left-0 z-30 mb-2 w-44 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 shadow-lg">
                  <label className="flex items-center justify-between">{t('推理强度', 'Effort')}
                    <select value={effort} disabled={fastMode} onChange={e => void handleSelectEffort(e.target.value as AiReasoningEffort)}>
                      {EFFORT_OPTIONS.map(opt => <option key={opt.id} value={opt.id}>{t(opt.zh, opt.en)}</option>)}
                    </select>
                  </label>
                  <label className="my-2 flex items-center justify-between">{t('快速模式', 'Fast mode')}
                    <input type="checkbox" checked={fastMode} onChange={e => setFastMode(e.target.checked)} />
                  </label>
                  <div className="flex items-center justify-between text-[var(--text-secondary)]" title={formatCompactTokens(contextStats.displayedTokens) + ' / ' + formatCompactTokens(contextStats.contextWindow)}>
                    {t('上下文估算', 'Context estimate')} <span>{contextStats.percent}%</span>
                  </div>
                </div>}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={allowEdit}
                onClick={() => setAllowEdit((v) => !v)}
                title={
                  allowEdit
                    ? t('已开启 MCP 编辑权限：AI 可直接修改页面样式、内容与数据库', 'Edit permission on: AI can modify pages & databases via MCP')
                    : t('当前为只读模式：点击开启 AI 编辑权限', 'Read-only mode: click to allow AI edits')
                }
                className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>{t('编辑', 'Edit')}</span>
                <span
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    allowEdit ? 'bg-[var(--text-primary)]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-[var(--bg-canvas)] transition-transform ${
                      allowEdit ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                disabled={!loading && !activeTab.input.trim()}
                onClick={() => {
                  const run = requests.current.get(activeTab.id)
                  if (!run) { void sendQuestion(); return }
                  run.stopped = true
                  void window.topia.stopAi(run.id)
                }}
                aria-label={loading ? t('停止', 'Stop') : t('发送', 'Send')}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-blue)] text-white transition-opacity hover:opacity-90 disabled:opacity-35"
              >
                {loading ? <Square size={12} fill="currentColor" /> : <ArrowUp size={14} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}
