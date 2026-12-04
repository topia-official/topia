import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useRef, useState, type DragEvent as ReactDragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import { BLOCK_DRAG_TYPE, type BlockPageDrag } from '@topia/editor'
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Home,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SquarePen,
  Trash2
} from 'lucide-react'
import {
  createRichTextDraft,
  requestsNewTab,
  sliceRichText,
  workspaceLink,
  type DatabaseSidebarView,
  type PageTreeNode,
  type PinnedDatabaseView,
  type SpaceRecord
} from '@topia/core/shared'
import type { MoveBlockInput } from '@topia/core'
import { SidebarPageMenu } from './SidebarPageMenu'
import { WorkspaceAvatar } from './WorkspaceAvatar'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'
import { PAGE_DRAG_TYPE, SidebarGroups, SidebarSectionToggle, type SetSidebarSections, type SidebarSectionState } from './SidebarSections'

interface PageMenuContext {
  node: PageTreeNode
  row: HTMLElement
  opener: HTMLElement
  anchor: () => DOMRect
}

interface RenameSession {
  pageId: string
  row: HTMLElement
  draft: ReturnType<typeof createRichTextDraft>
}

type PageDropZone = 'before' | 'inside' | 'after'

function pageDropZone(row: HTMLElement, clientY: number): PageDropZone {
  const bounds = row.getBoundingClientRect()
  const fraction = (clientY - bounds.top) / bounds.height
  if (fraction < 1 / 3) return 'before'
  if (fraction > 2 / 3) return 'after'
  return 'inside'
}

const dropIndicator: Record<PageDropZone, string> = {
  before: 'border-t-2 border-[var(--accent-blue)]',
  inside: 'ring-1 ring-[var(--accent-blue)] bg-[var(--accent-blue)]/10',
  after: 'border-b-2 border-[var(--accent-blue)]'
}

interface SidebarProps {
  blockPageDrag: RefObject<BlockPageDrag | null>
  collapsed: boolean
  sections: SidebarSectionState
  setSections: SetSidebarSections
  spaces: SpaceRecord[]
  pageTree: PageTreeNode[]
  favorites: PageTreeNode[]
  pinnedDatabaseViews: PinnedDatabaseView[]
  trashCount: number
  activePageId: string | null
  activeDatabaseViewId?: string
  homeActive: boolean
  onResize: (width: number) => void
  onOpenHome: () => void
  onSelectPage: (pageId: string, newTab?: boolean) => void
  onSelectDatabaseView: (blockId: string, viewId: string, newTab?: boolean) => void
  onCreatePage: (parentId: string, parentTable: 'space' | 'block') => void
  onDuplicatePage: (pageId: string) => void
  onToggleFavorite: (pageId: string) => void
  onMovePageToDialog: (pageId: string) => void
  onMovePageDirect: (input: MoveBlockInput) => void
  onTrashPage: (pageId: string) => void
  onOpenSearch: () => void
  onOpenSettings: () => void
  onOpenTrash: () => void
}

export function Sidebar({
  blockPageDrag,
  collapsed,
  sections,
  setSections,
  spaces,
  pageTree,
  favorites,
  pinnedDatabaseViews,
  trashCount,
  activePageId,
  activeDatabaseViewId,
  homeActive,
  onResize,
  onOpenHome,
  onSelectPage,
  onSelectDatabaseView,
  onCreatePage,
  onDuplicatePage,
  onToggleFavorite,
  onMovePageToDialog,
  onMovePageDirect,
  onTrashPage,
  onOpenSearch,
  onOpenSettings,
  onOpenTrash
}: SidebarProps) {
  const t = useUiText()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [contextMenu, setContextMenu] = useState<PageMenuContext | null>(null)
  const [renaming, setRenaming] = useState<RenameSession | null>(null)
  const [renameError, setRenameError] = useState('')
  const [pinError, setPinError] = useState('')
  const renameSession = useRef<RenameSession | null>(null)
  const renameRequest = useRef(0)
  const composing = useRef(false)
  const [draggingPageId, setDraggingPageId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; zone: PageDropZone } | null>(null)
  const [blockTarget, setBlockTarget] = useState<{ id: string; favorite: boolean; operation: 'move' | 'copy' } | null>(null)
  const resizingRef = useRef(false)

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent): void => {
      if (!resizingRef.current) return
      const next = Math.min(420, Math.max(200, e.clientX))
      onResize(next)
    }
    const handleMouseUp = (): void => {
      resizingRef.current = false
    }
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [onResize])

  useEffect(() => {
    if (!collapsed) return
    renameRequest.current++
    renameSession.current = null
    setRenaming(null)
    setContextMenu(null)
  }, [collapsed])

  useEffect(() => {
    const clear = () => setBlockTarget(null)
    window.addEventListener('dragend', clear, true)
    window.addEventListener('drop', clear, true)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('dragend', clear, true)
      window.removeEventListener('drop', clear, true)
      window.removeEventListener('blur', clear)
    }
  }, [])

  if (collapsed) return null

  const defaultSpace = spaces[0]

  const toggleExpand = (id: string, defaultExpanded: boolean): void => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? defaultExpanded) }))
  }

  function closeMenu(restore: boolean) {
    setContextMenu(null)
    if (restore && contextMenu?.opener.isConnected) contextMenu.opener.focus({ preventScroll: true })
  }

  async function beginRename(pageId: string, row: HTMLElement) {
    const request = ++renameRequest.current
    setContextMenu(null)
    setRenameError('')
    row.focus({ preventScroll: true })
    try {
      const block = await window.topia.getBlock(pageId)
      if (renameRequest.current !== request || !row.isConnected || row.ownerDocument.activeElement !== row) return
      if (!block?.alive || block.format.page_locked) {
        setRenameError(block?.alive ? 'This page is locked' : 'This page is unavailable')
        return
      }
      const session = { pageId, row, draft: createRichTextDraft(block.properties.title) }
      renameSession.current = session
      composing.current = false
      setRenaming(session)
    } catch {
      if (renameRequest.current === request && row.isConnected) setRenameError('Could not open the page title')
    }
  }

  function finishRename(session: RenameSession, restore: boolean, field?: HTMLTextAreaElement) {
    // Enter and the focus change it triggers can both reach this handler.
    if (renameSession.current !== session) return
    renameSession.current = null
    composing.current = false
    setRenaming(null)
    if (restore && session.row.isConnected) session.row.focus({ preventScroll: true })
    if (!field || field.value === session.draft.initialText || field.value.trim() === session.draft.initialText) return
    const text = field.value
    const title = sliceRichText(session.draft.update(text, field.selectionEnd ?? undefined),
      text.length - text.trimStart().length, text.trimEnd().length)
    void window.topia.updateBlockProperties(session.pageId, { title }).catch(() => setRenameError('Could not rename the page'))
  }

  function rowHandlers(node: PageTreeNode) {
    return {
      role: 'link', tabIndex: 0, 'aria-label': node.title,
      'aria-current': !homeActive && activePageId === node.id ? 'page' as const : undefined,
      onClick: (event: ReactMouseEvent<HTMLDivElement>) => onSelectPage(node.id, requestsNewTab(event)),
      onAuxClick: (event: ReactMouseEvent<HTMLDivElement>) => {
        if (event.button !== 1 || (event.target as Element).closest('button,input,textarea')) return
        event.preventDefault()
        onSelectPage(node.id, true)
      },
      onContextMenu: (event: ReactMouseEvent<HTMLDivElement>) => {
        if ((event.target as Element).closest('[data-sidebar-rename]')) return
        event.preventDefault()
        const point = new DOMRect(event.clientX, event.clientY, 0, 0)
        const row = event.currentTarget
        setContextMenu({ node, row, opener: row, anchor: () => point })
      },
      onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.currentTarget !== event.target || event.nativeEvent.isComposing) return
        const row = event.currentTarget
        if (event.key === 'F2') void beginRename(node.id, row)
        else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
          setContextMenu({ node, row, opener: row, anchor: () => row.getBoundingClientRect() })
        } else if (event.key === 'Enter') onSelectPage(node.id)
        else return
        event.preventDefault()
        event.stopPropagation()
      }
    }
  }

  function menuButton(node: PageTreeNode, favorite = false) {
    const expanded = contextMenu?.node.id === node.id && Boolean(contextMenu.row.dataset.sidebarFavoriteId) === favorite
    return <button type="button" title={t('页面操作', 'Page actions')} aria-label={t('页面操作', 'Page actions', true)} aria-haspopup="menu" aria-expanded={expanded}
      onClick={event => {
        event.stopPropagation()
        const opener = event.currentTarget
        const row = opener.closest<HTMLElement>('[data-sidebar-row]')
        if (!row) return
        if (expanded) closeMenu(true)
        else setContextMenu({ node, row, opener, anchor: () => opener.getBoundingClientRect() })
      }}
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)]">
      <MoreHorizontal size={13} aria-hidden />
    </button>
  }

  function pageTitle(node: PageTreeNode, favorite = false) {
    const session = renaming
    if (session?.pageId !== node.id || Boolean(session.row.dataset.sidebarFavoriteId) !== favorite) {
      return <span className="min-w-0 flex-1 truncate">{node.title || 'Untitled'}</span>
    }
    return <textarea rows={1} wrap="off" aria-label={t('侧栏页面名称', 'Page title in sidebar', true)} data-sidebar-rename autoFocus
      defaultValue={session.draft.initialText} placeholder="Untitled"
      onFocus={event => event.currentTarget.select()}
      onClick={event => event.stopPropagation()}
      onCompositionStart={() => { composing.current = true }}
      onCompositionEnd={event => {
        composing.current = false
        session.draft.update(event.currentTarget.value, event.currentTarget.selectionEnd ?? undefined)
      }}
      onInput={event => {
        const { isComposing, inputType } = event.nativeEvent as InputEvent
        if (composing.current || isComposing) return
        session.draft.update(event.currentTarget.value, event.currentTarget.selectionEnd ?? undefined, inputType)
      }}
      onBlur={event => finishRename(session, false, event.currentTarget)}
      onKeyDown={event => {
        if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        finishRename(session, true, event.key === 'Enter' ? event.currentTarget : undefined)
      }}
      className="selectable-text h-[22px] min-w-0 flex-1 resize-none overflow-hidden rounded border border-[var(--accent-blue)] bg-[var(--bg-canvas)] px-1 text-[13px] leading-5 text-[var(--text-primary)] focus:outline-none" />
  }

  function viewShortcut(blockId: string, view: DatabaseSidebarView, depth: number, databaseTitle?: string) {
    const selected = !homeActive && activePageId === blockId && activeDatabaseViewId === view.id
    const label = databaseTitle ? `${view.name} · ${databaseTitle}` : view.name
    const pinLabel = view.pinned ? t('取消固定', 'Unpin from sidebar', true) : t('固定到侧栏', 'Pin to sidebar', true)
    return <div key={view.id} style={{ paddingLeft: 8 + depth * 14 }}
      className={'group/view flex h-[30px] min-w-0 items-center gap-0.5 rounded-md pr-1.5 ' +
        (selected ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]' :
          'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]')}>
      <button type="button" data-sidebar-view-id={view.id} data-sidebar-pinned-view={databaseTitle ? '' : undefined}
        aria-current={selected ? 'page' : undefined} title={label} aria-label={label}
        onClick={event => onSelectDatabaseView(blockId, view.id, requestsNewTab(event))}
        onAuxClick={event => {
          if (event.button !== 1) return
          event.preventDefault()
          onSelectDatabaseView(blockId, view.id, true)
        }}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1 rounded text-left text-[13px] focus-visible:outline focus-visible:outline-[var(--accent-blue)]">
        <span className="grid size-5 shrink-0 place-items-center text-[var(--text-muted)]" aria-hidden>
          {databaseTitle ? <Pin size={12} /> : <span className="size-1 rounded-full bg-current" />}
        </span>
        <span className="min-w-0 truncate">{view.name}</span>
        {databaseTitle && <span className="min-w-0 truncate text-[11px] font-normal text-[var(--text-muted)]" aria-hidden>· {databaseTitle}</span>}
      </button>
      <button type="button" title={pinLabel} aria-label={pinLabel}
        className="grid size-5 shrink-0 place-items-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-active)] focus-visible:opacity-100 group-hover/view:opacity-100 group-focus-within/view:opacity-100"
        onClick={() => {
          setPinError('')
          void window.topia.setDatabaseViewSidebarPin(blockId, view.id, !view.pinned)
            .catch(() => setPinError('无法更新此视图的侧栏固定状态'))
        }}>
        {view.pinned ? <PinOff size={12} aria-hidden /> : <Pin size={12} aria-hidden />}
      </button>
    </div>
  }

  function handleBlockDrag(event: ReactDragEvent<HTMLDivElement>, page: PageTreeNode, favorite = false): boolean {
    if (!event.dataTransfer.types.includes(BLOCK_DRAG_TYPE)) return false
    const drag = blockPageDrag.current
    if (!drag || page.type !== 'page' || page.page_locked || !drag.canDropOn(page.id)) return true
    event.preventDefault()
    const copy = drag.copy || event.altKey
    if (event.type === 'drop') {
      setBlockTarget(null)
      if (event.dataTransfer.getData(BLOCK_DRAG_TYPE) === drag.sourceId) void drag.dropOn(page, copy)
    } else {
      const operation = copy ? 'copy' : 'move'
      event.dataTransfer.dropEffect = operation
      setBlockTarget(current => current?.id === page.id && current.favorite === favorite && current.operation === operation
        ? current : { id: page.id, favorite, operation })
    }
    return true
  }

  function leaveBlockTarget(event: ReactDragEvent<HTMLDivElement>, id: string, favorite: boolean) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setBlockTarget(current => current?.id === id && current.favorite === favorite ? null : current)
  }

  const renderNode = (node: PageTreeNode, depth: number, ancestorDragged = false) => {
    const defaultExpanded = depth === 0 && !node.databaseViews?.length
    const isExpanded = expanded[node.id] ?? defaultExpanded
    const activeChildView = isExpanded && node.databaseViews?.some(view => view.id === activeDatabaseViewId)
    const isActive = !homeActive && node.id === activePageId && !activeChildView
    const forbidden = ancestorDragged || draggingPageId === node.id
    const zone = dropTarget?.id === node.id ? dropTarget.zone : null
    const blockDrop = blockTarget?.id === node.id && !blockTarget.favorite ? blockTarget.operation : undefined

    return (
      <div key={node.id}>
        <div
          data-sidebar-page-id={node.id}
          data-sidebar-block-drop={blockDrop}
          data-sidebar-row=""
          {...rowHandlers(node)}
          aria-current={isActive ? 'page' : undefined}
          draggable={!(renaming?.pageId === node.id && !renaming.row.dataset.sidebarFavoriteId)}
          onDragStart={(e) => {
            e.stopPropagation()
            e.dataTransfer.effectAllowed = 'linkMove'
            e.dataTransfer.setData(PAGE_DRAG_TYPE, node.id)
            setDraggingPageId(node.id)
          }}
          onDragEnd={() => {
            setDraggingPageId(null)
            setDropTarget(null)
          }}
          onDragEnter={event => handleBlockDrag(event, node)}
          onDragOver={(e) => {
            if (handleBlockDrag(e, node) || !e.dataTransfer.types.includes(PAGE_DRAG_TYPE) || !draggingPageId || forbidden) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropTarget({ id: node.id, zone: pageDropZone(e.currentTarget, e.clientY) })
          }}
          onDragLeave={event => { leaveBlockTarget(event, node.id, false); setDropTarget(null) }}
          onDrop={(e) => {
            if (handleBlockDrag(e, node) || !e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return
            e.preventDefault()
            setDropTarget(null)
            if (!draggingPageId || forbidden) return
            const placement = pageDropZone(e.currentTarget, e.clientY)
            setDraggingPageId(null)
            if (placement === 'inside') {
              setExpanded((prev) => ({ ...prev, [node.id]: true }))
              onMovePageDirect({ blockId: draggingPageId, targetParentId: node.id, targetParentTable: 'block' })
            } else {
              onMovePageDirect({
                blockId: draggingPageId,
                targetParentId: node.parent_id,
                targetParentTable: depth === 0 ? 'space' : 'block',
                ...(placement === 'before' ? { beforeId: node.id } : { afterId: node.id })
              })
            }
          }}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex h-[30px] cursor-pointer items-center gap-1 rounded-[6px] pr-1.5 text-[13.5px] transition-colors focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-[var(--accent-blue)] ${
            isActive
              ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          } ${blockDrop ? dropIndicator.inside : zone ? dropIndicator[zone] : ''}`}
        >
          <button
            type="button"
            aria-label={node.databaseViews?.length ? (isExpanded ? t('折叠数据库视图', 'Collapse database views') : t('展开数据库视图', 'Expand database views')) : (isExpanded ? t('折叠子页面', 'Collapse subpages') : t('展开子页面', 'Expand subpages'))}
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation()
              toggleExpand(node.id, defaultExpanded)
            }}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-active)] ${
              node.has_children || node.databaseViews?.length ? 'opacity-70' : 'opacity-25'
            }`}
          >
            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>

          <span data-sidebar-icon="" className="flex shrink-0 items-center text-[14px]">
            {<PageIcon value={node.icon} fallback={<FileText size={14} />} />}
          </span>

          {pageTitle(node)}

          <div className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            {menuButton(node)}
            <button
              type="button"
              title={t('新建子页面', 'New subpage')}
              onClick={(e) => {
                e.stopPropagation()
                setExpanded((prev) => ({ ...prev, [node.id]: true }))
                onCreatePage(node.id, 'block')
              }}
              className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
            >
              <Plus size={13} />
            </button>
          </div>
        </div>

        {isExpanded && <>
          {node.databaseViews?.map(view => viewShortcut(node.id, view, depth + 1))}
          {node.children.map(child => renderNode(child, depth + 1, forbidden))}
        </>}
      </div>
    )
  }

  return (
    <aside
      data-desktop-sidebar=""
      className="relative flex h-full w-[var(--desktop-sidebar-width)] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      {/* Workspace header */}
      <div data-sidebar-workspace-row="" className="flex h-10 shrink-0 items-center justify-between gap-2 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {defaultSpace && <WorkspaceAvatar key={defaultSpace.id} space={defaultSpace} />}
          <WorkspaceSwitcher space={defaultSpace} />
        </div>

        <div className="flex items-center gap-0.5">
          {defaultSpace && (
            <button
              type="button"
              data-sidebar-create-page=""
              onClick={() => onCreatePage(defaultSpace.id, 'space')}
              title={t('新建页面', 'New page') + ' (Cmd/Ctrl+N)'}
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <SquarePen size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Search and Home */}
      <div className="space-y-1.5 px-2.5 pb-2.5">
        <button
          type="button"
          data-sidebar-search=""
          onClick={onOpenSearch}
          className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 pr-2 text-[13px] text-[var(--text-muted)] shadow-2xs transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <span className="flex min-w-0 items-center gap-[7px]">
            <span className="grid w-6 shrink-0 place-items-center"><Search size={14} /></span>
            <span className="truncate">{t('搜索工作区', 'Search or ask', true)}</span>
          </span>
          <kbd className="shrink-0 rounded bg-[var(--bg-badge)] px-1.5 py-0.5 text-[10px]">{window.topia.platform === 'darwin' ? '⌘K' : 'Ctrl+K'}</kbd>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenHome}
            className={`flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${
              homeActive
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Home size={14} />
            <span>{t('主页', 'Home')}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={t('设置', 'Settings', true)} data-open-settings=""
            className="flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Settings size={14} />
            <span>{t('设置', 'Settings')}</span>
          </button>
        </div>
      </div>

      {/* Scrollable tree */}
      <div className="topia-scroller flex-1 overflow-y-auto px-2 pb-4">
        {pinError && <p role="alert" className="px-2 py-1 text-[12px] text-[var(--accent-red)]">{pinError}</p>}
        {favorites.length > 0 && (
          <div className="mb-3">
            <SidebarSectionToggle id="favorites" name={t('收藏', 'Favorites', true)} sections={sections} setSections={setSections} />
            {!sections.collapsed?.favorites && favorites.map(fav => {
              const blockDrop = blockTarget?.id === fav.id && blockTarget.favorite ? blockTarget.operation : undefined
              return (
                <div
                  key={fav.id}
                  data-sidebar-favorite-id={fav.id}
                  data-sidebar-block-drop={blockDrop}
                  data-sidebar-row=""
                  {...rowHandlers(fav)}
                  onDragEnter={event => handleBlockDrag(event, fav, true)}
                  onDragOver={event => handleBlockDrag(event, fav, true)}
                  onDragLeave={event => leaveBlockTarget(event, fav.id, true)}
                  onDrop={event => handleBlockDrag(event, fav, true)}
                  className={`group flex h-[30px] cursor-pointer items-center gap-2 rounded-[6px] px-2 text-[13.5px] transition-colors focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-[var(--accent-blue)] ${
                    !homeActive && fav.id === activePageId
                      ? 'bg-[var(--bg-active)] font-medium text-[var(--text-primary)]'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  } ${blockDrop ? dropIndicator.inside : ''}`}
                >
                  <span data-sidebar-icon="" className="shrink-0 text-[14px]">
                    {<PageIcon value={fav.icon} fallback={<FileText size={14} />} />}
                  </span>
                  {pageTitle(fav, true)}
                  <div className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    {menuButton(fav, true)}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {pinnedDatabaseViews.length > 0 && <div className="mb-3">
          <SidebarSectionToggle id="pinned" name={t('固定视图', 'Pinned views', true)} sections={sections} setSections={setSections} />
          {!sections.collapsed?.pinned && pinnedDatabaseViews.map(view => viewShortcut(view.blockId, view, 0, view.databaseTitle))}
        </div>}

        <SidebarGroups sections={sections} setSections={setSections} pageTree={pageTree} favorites={favorites}
          draggingPageId={draggingPageId} activePageId={homeActive ? null : activePageId} onSelectPage={onSelectPage} />

        <div>
          <div
            onDragOver={(e) => {
              if (!draggingPageId || !e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setDropTarget({ id: '__root__', zone: 'inside' })
            }}
            onDragLeave={() => setDropTarget(null)}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return
              e.preventDefault()
              setDropTarget(null)
              if (draggingPageId && defaultSpace) {
                onMovePageDirect({ blockId: draggingPageId, targetParentId: defaultSpace.id, targetParentTable: 'space' })
              }
              setDraggingPageId(null)
            }}
            className={`group flex items-center gap-1 rounded ${
              dropTarget?.id === '__root__' ? 'bg-[var(--accent-blue)]/15' : ''
            }`}
          >
            <SidebarSectionToggle id="private" name={t('私有页面', 'Private', true)} sections={sections} setSections={setSections} />
            {defaultSpace && (
              <button
                type="button"
                title={t('新建根页面', 'New root page')}
                onClick={() => onCreatePage(defaultSpace.id, 'space')}
                className="mr-1 flex h-4 w-4 items-center justify-center rounded text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] group-hover:opacity-100 group-focus-within:opacity-100"
              >
                <Plus size={12} />
              </button>
            )}
          </div>
          {!sections.collapsed?.private && pageTree.map((node) => renderNode(node, 0))}
        </div>
      </div>

      {/* Bottom utilities */}
      <div data-sidebar-footer="" className="border-t border-[var(--border-subtle)] p-2">
        {renameError && <p role="alert" className="px-2 py-1 text-[12px] text-[var(--accent-red)]">{renameError}</p>}
        <button
          type="button"
          onClick={onOpenTrash}
          className="flex h-[30px] w-full items-center gap-2 rounded-[6px] px-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Trash2 size={14} />
          <span>{t('回收站', 'Trash', true)}</span>
          {trashCount > 0 && (
            <span className="ml-auto rounded-full bg-[var(--bg-badge)] px-1.5 text-[11px] text-[var(--text-muted)]">
              {trashCount}
            </span>
          )}
        </button>
      </div>

      {contextMenu && <SidebarPageMenu key={contextMenu.node.id} anchor={contextMenu.anchor}
        opener={contextMenu.opener} favorite={contextMenu.node.is_favorite}
        onClose={closeMenu}
        onRename={() => void beginRename(contextMenu.node.id, contextMenu.row)}
        onToggleFavorite={() => { closeMenu(true); onToggleFavorite(contextMenu.node.id) }}
        onDuplicate={() => { closeMenu(true); onDuplicatePage(contextMenu.node.id) }}
        onCopyLink={() => {
          closeMenu(true)
          void navigator.clipboard.writeText(workspaceLink({ pageId: contextMenu.node.id }))
        }}
        onMove={() => { closeMenu(true); onMovePageToDialog(contextMenu.node.id) }}
        onTrash={() => { closeMenu(true); onTrashPage(contextMenu.node.id) }} />}

      {/* Resize handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        onMouseDown={() => {
          resizingRef.current = true
        }}
        className="absolute top-0 right-0 h-full w-1 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent-blue)]/40"
      />
    </aside>
  )
}
