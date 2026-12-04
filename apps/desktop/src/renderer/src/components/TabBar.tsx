import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Minus,
  PanelLeft,
  Plus,
  Square,
  X
} from 'lucide-react'
import type { TabItemState, TabPageMetadata } from '@topia/core'
import type { DesktopPlatform } from '../../../shared/ipc'

const TAB_DRAG_TYPE = 'application/x-topia-tab'

interface TabBarProps {
  platform: DesktopPlatform
  tabs: TabItemState[]
  activeTabId: string
  tabMetaByPageId: Record<string, TabPageMetadata>
  sidebarCollapsed: boolean
  canGoBack: boolean
  canGoForward: boolean
  onSelectTab: (tabId: string, keepTabFocus?: boolean) => void
  onCloseTab: (tabId: string) => void
  onReorderTab: (sourceId: string, targetId: string, side: 'before' | 'after') => void
  onNewTab: () => void
  onGoBack: () => void
  onGoForward: () => void
  onToggleSidebar: () => void
}

export function TabBar({
  platform,
  tabs,
  activeTabId,
  tabMetaByPageId,
  sidebarCollapsed,
  canGoBack,
  canGoForward,
  onSelectTab,
  onCloseTab,
  onReorderTab,
  onNewTab,
  onGoBack,
  onGoForward,
  onToggleSidebar
}: TabBarProps) {
  const t = useUiText()
  const isMac = platform === 'darwin'
  const strip = useRef<HTMLDivElement>(null)
  const sourceTab = useRef<string>(undefined)
  const [dragging, setDragging] = useState<string>()
  const [drop, setDrop] = useState<{ id: string; side: 'before' | 'after' }>()
  const [fullScreen, setFullScreen] = useState(false)

  useEffect(() => {
    if (!isMac) return
    let awaitingInitialState = true
    const api = window.topia
    const unsubscribe = api.onWindowFullScreenChanged((next) => {
      awaitingInitialState = false
      setFullScreen(next)
    })
    void api.isWindowFullScreen().then((initial) => {
      if (awaitingInitialState) setFullScreen(initial)
    })
    return () => {
      awaitingInitialState = false
      unsubscribe()
    }
  }, [isMac])

  const tabElement = (id: string) => strip.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"]`)
  useEffect(() => {
    tabElement(activeTabId)?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions)
  }, [activeTabId])

  function stopDrag() {
    sourceTab.current = undefined
    setDragging(undefined)
    setDrop(undefined)
  }

  function targetSide(event: DragEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after'
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>, tab: TabItemState, index: number) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (event.altKey && direction) {
      event.preventDefault()
      const neighbor = tabs[index + direction]
      if (neighbor) onReorderTab(tab.id, neighbor.id, direction < 0 ? 'before' : 'after')
      return
    }
    if (event.altKey) return
    const next = direction ? tabs[(index + direction + tabs.length) % tabs.length] :
      event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) :
      event.key === 'Enter' || event.key === ' ' ? tab : undefined
    if (!next) return
    event.preventDefault()
    onSelectTab(next.id, Boolean(direction) || event.key === 'Home' || event.key === 'End')
    tabElement(next.id)?.focus()
  }

  return (
    <header
      data-desktop-tabbar=""
      className={`app-drag-region flex h-[38px] shrink-0 items-center border-b border-[var(--border-subtle)] bg-[var(--bg-tabbar)] text-[13px] ${isMac ? 'pr-2' : ''}`}
    >
      <div className={`flex h-full shrink-0 items-center pr-1 ${isMac && !fullScreen ? 'pl-[76px]' : 'pl-2'} ${
        sidebarCollapsed ? '' : 'w-[var(--desktop-sidebar-width)]'
      }`}>
        <div className="app-no-drag flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-expanded={!sidebarCollapsed}
            title={(sidebarCollapsed ? t('展开侧边栏', 'Show sidebar') : t('折叠侧边栏', 'Hide sidebar')) + (isMac ? ' (⌘\\\\)' : ' (Ctrl+\\\\)')}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <PanelLeft size={15} />
          </button>
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            title={t('后退', 'Back')}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:hover:bg-transparent"
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            title={t('前进', 'Forward')}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:hover:bg-transparent"
          >
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      <div ref={strip} data-tab-strip="" onDragOver={event => {
        const viewport = strip.current
        if (!sourceTab.current || !viewport) return
        const { left, right } = viewport.getBoundingClientRect()
        if (event.clientX < left + 24) viewport.scrollLeft -= 16
        else if (event.clientX > right - 24) viewport.scrollLeft += 16
      }} onWheel={event => {
        if (!event.shiftKey && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY
      }} className="app-no-drag flex min-w-0 flex-1 items-end gap-0.5 self-stretch overflow-x-auto overflow-y-hidden pt-1 [scrollbar-width:none]">
        <div role="tablist" aria-label={t('页面标签', 'Page tabs')} className="flex shrink-0 items-end gap-0.5">
          {tabs.map((tab, index) => {
            const isActive = tab.id === activeTabId
            const meta = tabMetaByPageId[tab.pageId]
            const title = meta?.title || t('无标题', 'Untitled', true)
            const views = meta?.databaseViews
            const viewId = tab.selectedDatabaseViews?.[tab.pageId]
            const view = views && views.length > 1 ? views.find(item => item.id === viewId) ?? views[0] : undefined
            const label = view ? `${title} · ${view.name}` : title

            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault()
                    onCloseTab(tab.id)
                  }
                }}
                role="tab"
                data-tab-id={tab.id}
                data-tab-page-id={tab.pageId}
                data-tab-dragging={dragging === tab.id || undefined}
                data-tab-drop={drop?.id === tab.id ? drop.side : undefined}
                aria-selected={isActive}
                aria-label={label}
                title={label}
                tabIndex={isActive ? 0 : -1}
                draggable={tabs.length > 1}
                onDragStart={event => {
                  sourceTab.current = tab.id
                  setDragging(tab.id)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(TAB_DRAG_TYPE, tab.id)
                }}
                onDragOver={event => {
                  if (!sourceTab.current || sourceTab.current === tab.id) { setDrop(undefined); return }
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  const side = targetSide(event)
                  setDrop(current => current?.id === tab.id && current.side === side ? current : { id: tab.id, side })
                }}
                onDragLeave={event => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                    setDrop(current => current?.id === tab.id ? undefined : current)
                  }
                }}
                onDrop={event => {
                  const source = sourceTab.current
                  if (!source || event.dataTransfer.getData(TAB_DRAG_TYPE) !== source) return
                  event.preventDefault()
                  onReorderTab(source, tab.id, targetSide(event))
                  stopDrag()
                }}
                onDragEnd={stopDrag}
                onKeyDown={event => navigate(event, tab, index)}
                className={`group relative flex h-[32px] max-w-[210px] min-w-[110px] cursor-pointer items-center gap-1.5 rounded-t-md border-x border-t px-2.5 transition-colors data-[tab-dragging=true]:opacity-55 ${
                  isActive
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-tab-active)] text-[var(--text-primary)]'
                    : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {drop?.id === tab.id && <span aria-hidden className={`pointer-events-none absolute inset-y-0 z-10 w-0.5 rounded bg-[var(--accent-blue)] ${drop.side === 'before' ? 'left-0' : 'right-0'}`} />}
                <span data-tab-icon="" className="flex shrink-0 items-center text-[13px]">
                  {<PageIcon value={meta?.icon} fallback={<FileText size={13} className="opacity-70" />} />}
                </span>
                <span className="flex min-w-0 items-center gap-1 font-medium">
                  {view && <span data-tab-view-name="" className="max-w-[105px] shrink-0 truncate">{view.name}</span>}
                  {view && <span className="shrink-0 text-[var(--text-muted)]" aria-hidden>·</span>}
                  <span className={'truncate ' + (view ? 'font-normal text-[var(--text-muted)]' : '')}>{title}</span>
                </span>
                <button
                  type="button"
                  aria-label={t(`关闭标签 ${label}`, `Close tab ${label}`)}
                  tabIndex={isActive ? 0 : -1}
                  disabled={tabs.length <= 1}
                  onClick={(e) => {
                    e.stopPropagation()
                    onCloseTab(tab.id)
                  }}
                  className={`ml-auto flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-active)] disabled:invisible ${
                    isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-80'
                  }`}
                >
                  <X size={11} />
                </button>
              </div>
            )
          })}
        </div>

        <button
          type="button"
          onClick={onNewTab}
          title={t('新建标签页', 'New tab') + ' (Cmd/Ctrl+T)'}
          className="mb-1 ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Plus size={14} />
        </button>

        <div className="app-drag-region flex-1 self-stretch" />
      </div>

      {!isMac && (
        <div className="app-no-drag flex h-full items-center">
          <button
            type="button"
            aria-label={t('最小化', 'Minimize', true)}
            onClick={() => void window.topia.windowControl('minimize')}
            className="flex h-full w-11 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            aria-label={t('最大化', 'Maximize', true)}
            onClick={() => void window.topia.windowControl('maximize')}
            className="flex h-full w-11 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <Square size={12} />
          </button>
          <button
            type="button"
            aria-label={t('关闭窗口', 'Close', true)}
            onClick={() => void window.topia.windowControl('close')}
            className="flex h-full w-11 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--accent-red)] hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </header>
  )
}
