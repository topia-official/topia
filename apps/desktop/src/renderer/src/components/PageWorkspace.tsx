import { WebShare } from './WebShare'
import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Clock,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Link2,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Redo2,
  Send,
  Sparkles,
  Star,
  Table2,
  Trash2,
  Undo2,
  Unlock,
  X
} from 'lucide-react'
import {
  SYNCED_REFERENCE_PREFIXES,
  audioMimeType,
  imageMimeType,
  MEDIA_FILE_ACCEPT,
  SVG_MIME_TYPE,
  pdfMimeType,
  plainTextToRichText,
  requestsNewTab,
  richTextToPlainText,
  videoMimeType,
  workspaceLink,
  type BlockRecord,
  type BlockSubtree,
  type BreadcrumbItem,
  type DatabasePeekMode,
  type CommentRecord,
  type PageFont,
  type PageBacklink
} from '@topia/core/shared'
import { PageHistoryDrawer } from './PageHistoryDrawer'
import { InlineAiModal, type InlineAiContext } from './InlineAiModal'
import { AiSidebarDrawer } from './AiSidebarDrawer'
import {
  closeActivePluginPanel,
  PluginPanelDrawer,
  setActivePluginPageId,
  usePluginUi
} from './PluginsHost'
import { useWorkspacePageStyle } from '../utils/workspace-style'
import { DatabaseContainer, type DatabaseActions, type DatabaseRecordSource, type DatabaseViewport } from '@topia/database'
import { BlockEditor, embeddedSvgFile, restoreNativeSelection, snapshotNativeSelection, type BlockEditorActions, type BlockEditorHandle,
  type BlockSelectionSnapshot, type EditorColor, type TextSelectionSnapshot } from '@topia/editor'
import { RecordProperties, RecordTemplatePicker, useRecordBundle } from './RecordProperties'
import { desktopAttachments, submitFormWithAttachments } from './database-attachments'
import { PageHeader } from './PageHeader'
import { PageBreadcrumbs } from './PageBreadcrumbs'
import { PageFindController } from './PageFindController'
import { RecordPeek } from './RecordPeek'

type PageDrawer = 'comments' | 'history' | 'ai'
export type PageSelectionSnapshot = BlockSelectionSnapshot | { kind: 'title'; selection: TextSelectionSnapshot }

export interface PageWorkspaceHandle {
  rememberSelection: () => void
}

const searchMentionPages = (query: string) => window.topia.search(query, 12, { titleOnly: true, recentOnly: !query })
const resolvePageMentionIcons = async (ids: string[]) => {
  const pages = await window.topia.getTabPageMetadata(ids)
  return Object.fromEntries(Object.entries(pages).map(([id, page]) => [id, page.icon || '📄']))
}
const searchPageCreationLocations = (query: string) => window.topia.searchPageCreationLocations(query)

interface PageWorkspaceProps {
  workspacePath: string
  onShareSettings: () => void
  tabId: string | null
  scrollPositions: Map<string, number>
  databaseViewports: Map<string, DatabaseViewport>
  writingSelections: Map<string, PageSelectionSnapshot>
  restoreEditorFocus: boolean
  selectedDatabaseViews: Record<string, string>
  onSelectDatabaseView: (blockId: string, viewId: string) => void
  dateViewAnchors?: Record<string, string>
  onDateViewNavigate: (viewId: string, day: string) => void
  recordPeekWidth: number
  onResizeRecordPeek: (width: number) => void
  lastEditorColor?: EditorColor
  onRememberColor: (color: EditorColor) => void
  subtree: BlockSubtree | null
  searchBlockId?: string
  onCollapseRevealedBlock: (id: string) => BlockRecord | undefined
  onToggleSaved: (block: BlockRecord) => void
  breadcrumbs: BreadcrumbItem[]
  canUndo: boolean
  canRedo: boolean
  onNavigatePage: (pageId: string, blockId?: string) => void
  onOpenInNewTab: (pageId: string, blockId?: string) => void
  onRequestMoveTo: BlockEditorActions['onRequestMoveTo']
  onUndo: () => void
  onRedo: () => void
  onToggleFavorite: (pageId: string) => void
  onTrashPage: (pageId: string) => void
  editSelectedBlocks: BlockEditorActions['editSelectedBlocks']
  registerBlockPageDrag: BlockEditorActions['registerBlockPageDrag']
  onRefreshFormattedPage: (pageId: string) => Promise<void>
  onRefresh: () => void
}

export const PageWorkspace = forwardRef<PageWorkspaceHandle, PageWorkspaceProps>(function PageWorkspace({
  workspacePath,
  onShareSettings,
  subtree,
  selectedDatabaseViews,
  onSelectDatabaseView,
  dateViewAnchors,
  onDateViewNavigate,
  recordPeekWidth,
  onResizeRecordPeek,
  lastEditorColor,
  onRememberColor,
  searchBlockId,
  onCollapseRevealedBlock,
  onToggleSaved,
  breadcrumbs,
  canUndo,
  canRedo,
  onNavigatePage,
  onOpenInNewTab,
  onRequestMoveTo,
  onUndo,
  onRedo,
  onToggleFavorite,
  onTrashPage,
  editSelectedBlocks,
  registerBlockPageDrag,
  onRefreshFormattedPage,
  onRefresh,
  tabId,
  scrollPositions,
  databaseViewports,
  writingSelections,
  restoreEditorFocus
}, ref) {
  const t = useUiText()
  const workspace = useRef<HTMLElement>(null)
  const pageScroller = useRef<HTMLDivElement>(null)
  const scrollReady = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const databaseBody = useRef<HTMLDivElement>(null)
  const editorRef = useRef<BlockEditorHandle>(null)
  const [coverHost, setCoverHost] = useState<HTMLDivElement | null>(null)
  const uploadTargetRef = useRef<{ parentId?: string; afterBlockId?: string; beforeBlockId?: string }>({})
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [styleMenuOpen, setStyleMenuOpen] = useState(false)
  const workspaceStyle = useWorkspacePageStyle()
  const pluginUi = usePluginUi()
  const activePluginPanel = pluginUi.panels.find((p) => p.id === pluginUi.activePanelId) ?? null
  const [pageDrawer, setPageDrawer] = useState<PageDrawer | null>(null)
  const commentsOpen = pageDrawer === 'comments'
  const historyOpen = pageDrawer === 'history'
  const aiSidebarOpen = pageDrawer === 'ai'
  const [inlineAi, setInlineAi] = useState<InlineAiContext | null>(null)
  const [commentTargetId, setCommentTargetId] = useState<string | null>(null)
  const [comments, setComments] = useState<CommentRecord[]>([])
  const [commentDraft, setCommentDraft] = useState('')
  const [backlinkResult, setBacklinkResult] = useState<{ pageId: string; items: PageBacklink[] }>()
  const [peek, setPeek] = useState<{
    id: number
    rowId: string
    mode: Exclude<DatabasePeekMode, 'full'>
    source?: DatabaseRecordSource
  } | null>(null)
  const peekSequence = useRef(0)
  const peekRowId = peek?.rowId ?? null
  const peekOrigin = useRef<HTMLElement | null>(null)
  const closePeek = useCallback(() => {
    const source = peekOrigin.current
    const active = document.activeElement
    const restoreFocus = active === document.body || active?.closest('[data-record-peek]')
    peekOrigin.current = null
    setPeek(null)
    if (restoreFocus && source?.isConnected) requestAnimationFrame(() => {
      if (source.isConnected && document.activeElement === document.body) source.focus({ preventScroll: true })
    })
  }, [])
  const closeSidePeek = useCallback(() => {
    if (peek?.mode === 'side') closePeek()
  }, [closePeek, peek?.mode])
  const togglePageDrawer = (drawer: PageDrawer): void => {
    closeSidePeek()
    closeActivePluginPanel()
    setPageDrawer(pageDrawer === drawer ? null : drawer)
  }
  const [dbRefreshTick, setDbRefreshTick] = useState(0)

  useEffect(() => {
    if (searchBlockId) {
      peekOrigin.current = null
      setPeek(null)
    }
  }, [searchBlockId])

  const page = subtree?.root ?? null
  useEffect(() => {
    setActivePluginPageId(page?.id ?? null)
    return () => setActivePluginPageId(null)
  }, [page?.id])
  const isDatabasePage = page?.type === 'collection_view' || page?.type === 'collection_view_page'
  const pageScrollKey = page && tabId ? `${tabId}:${page.id}` : undefined
  const selectionRestored = useRef<string>(undefined)
  const rememberSelection = useCallback((active: Element | null = document.activeElement) => {
    if (!pageScrollKey || !active || !pageScroller.current?.contains(active)) return
    if (active instanceof HTMLTextAreaElement && active.matches('textarea[aria-label="Page title"]')) {
      writingSelections.set(pageScrollKey, { kind: 'title', selection: snapshotNativeSelection(active) })
    } else {
      const snapshot = editorRef.current?.snapshotSelection(active)
      if (snapshot) writingSelections.set(pageScrollKey, snapshot)
    }
  }, [pageScrollKey, writingSelections])
  useImperativeHandle(ref, () => ({ rememberSelection }), [rememberSelection])

  useEffect(() => {
    // Capture before the tab strip moves browser focus or the editor clears a cross-block selection.
    const pointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !pageScroller.current?.contains(event.target)) rememberSelection()
    }
    const focusOut = (event: FocusEvent) => {
      if (event.target instanceof Element) rememberSelection(event.target)
    }
    window.addEventListener('pointerdown', pointerDown, true)
    document.addEventListener('focusout', focusOut, true)
    return () => {
      window.removeEventListener('pointerdown', pointerDown, true)
      document.removeEventListener('focusout', focusOut, true)
    }
  }, [rememberSelection])

  useEffect(() => {
    if (!pageScrollKey || selectionRestored.current === pageScrollKey) return
    if (searchBlockId) { selectionRestored.current = pageScrollKey; return }
    if (!restoreEditorFocus) return
    const snapshot = writingSelections.get(pageScrollKey)
    if (!snapshot) return
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (active !== document.body && active?.getAttribute('data-tab-id') !== tabId) return
      selectionRestored.current = pageScrollKey
      if (snapshot.kind === 'title') {
        const title = pageScroller.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Page title"]')
        if (title) restoreNativeSelection(title, snapshot.selection)
      } else editorRef.current?.restoreSelection(snapshot)
    })
    return () => cancelAnimationFrame(frame)
  }, [pageScrollKey, restoreEditorFocus, searchBlockId, tabId, writingSelections])
  useLayoutEffect(() => {
    const scroller = pageScroller.current
    if (!scroller || !pageScrollKey) return
    if (isDatabasePage) {
      scrollReady.current = true
      return
    }
    const saved = scrollPositions.get(pageScrollKey)
    scrollReady.current = saved === undefined
    if (saved === undefined) return
    scroller.scrollTop = saved
    const frame = requestAnimationFrame(() => {
      // Child EditorViews mount after the initial layout and can move Chromium's scroll anchor.
      scroller.scrollTop = saved
      scrollReady.current = true
    })
    return () => cancelAnimationFrame(frame)
  }, [isDatabasePage, pageScrollKey, scrollPositions])
  const backlinks = backlinkResult && backlinkResult.pageId === page?.id ? backlinkResult.items : []
  useEffect(() => {
    if (peekRowId) void window.topia.recordPageVisit(peekRowId)
  }, [peekRowId])
  const recordBundle = useRecordBundle(page, dbRefreshTick)
  const activeCommentBlockId = commentTargetId ?? page?.id ?? null

  useEffect(() => { setCommentTargetId(null) }, [page?.id])

  useEffect(() => {
    if (!page) return
    setDbRefreshTick((t) => t + 1)
    let cancelled = false
    void window.topia.getBacklinks(page.id).then(items => {
      if (!cancelled) setBacklinkResult({ pageId: page.id, items })
    }).catch(() => {
      if (!cancelled) setBacklinkResult(undefined)
    })
    return () => { cancelled = true }
  }, [page])

  useEffect(() => {
    if (!activeCommentBlockId) return
    void window.topia.listComments(activeCommentBlockId).then(setComments)
  }, [activeCommentBlockId, dbRefreshTick])


  useEffect(() => {
    return window.topia.onWorkspaceChanged(({ toggleChange, blockChange }) => {
      if (!toggleChange && !blockChange) setDbRefreshTick((t) => t + 1)
    })
  }, [])

  useEffect(() => {
    if (!styleMenuOpen) return
    const close = (): void => setStyleMenuOpen(false)
    const timer = setTimeout(() => window.addEventListener('click', close), 0)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('click', close)
    }
  }, [styleMenuOpen])

  const handleUploadFiles = async (
    files: ArrayLike<File> | null,
    targetParentId?: string,
    afterBlockId?: string,
    beforeBlockId?: string
  ): Promise<void> => {
    const resolvedParentId = targetParentId ?? page?.id
    if (!resolvedParentId || !files || files.length === 0) return
    let lastInsertedId = afterBlockId
    for (const file of Array.from(files)) {
      const buffer = await file.arrayBuffer()
      const pdf = pdfMimeType(file.name, file.type)
      const audio = pdf ? undefined : audioMimeType(file.name, file.type)
      const video = pdf || audio ? undefined : videoMimeType(file.name, file.type)
      const image = pdf || audio || video ? undefined : imageMimeType(file.name, file.type)
      const isHtml = !pdf && !audio && !video && !image && (/\.html?$/i.test(file.name) || file.type === 'text/html')
      let htmlTitle = file.name.replace(/\.html?$/i, '').trim()
      if (isHtml) {
        try {
          const text = new TextDecoder().decode(buffer)
          const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(text)
          if (titleMatch?.[1]?.trim()) htmlTitle = titleMatch[1].trim().slice(0, 80)
        } catch {
          // Keep filename fallback
        }
      }
      const asset = await window.topia.uploadAsset({
        filename: file.name,
        mimeType: pdf || audio || video || image || (isHtml ? 'text/html' : file.type) || 'application/octet-stream',
        bytes: new Uint8Array(buffer)
      })
      const created = await window.topia.createBlock({
        parentId: resolvedParentId,
        type: pdf ? 'pdf' : audio ? 'audio' : video ? 'video' : image ? 'image' : isHtml ? 'html' : 'file',
        afterId: lastInsertedId,
        beforeId: lastInsertedId ? undefined : beforeBlockId,
        properties: {
          title: plainTextToRichText(isHtml ? htmlTitle : asset.filename),
          source: plainTextToRichText(`topia-asset://${asset.id}`)
        },
        format: {
          display_source: `topia-asset://${asset.id}`,
          ...(isHtml ? { toggle_collapsed: true } : {})
        }
      })
      lastInsertedId = created.id
    }
    onRefresh()
  }

  const pasteImageToParent = useCallback(async (file: File, parentId: string, afterBlockId?: string) => {
    const buffer = await file.arrayBuffer()
    const mimeType = imageMimeType(file.name, file.type) ?? 'image/png'
    const extension = mimeType === SVG_MIME_TYPE ? 'svg' : 'png'
    const asset = await window.topia.uploadAsset({
      filename: file.name || `screenshot-${Date.now()}.${extension}`,
      mimeType,
      bytes: new Uint8Array(buffer)
    })
    await window.topia.createBlock({
      parentId: parentId,
      type: 'image',
      afterId: afterBlockId,
      properties: {
        title: plainTextToRichText(asset.filename),
        source: plainTextToRichText(`topia-asset://${asset.id}`)
      },
      format: { display_source: `topia-asset://${asset.id}` }
    })
    onRefresh()
  }, [onRefresh])

  const notify = useCallback((message: string) => {
    setToastMessage(message)
    setTimeout(() => setToastMessage(current => current === message ? null : current), 2200)
  }, [])

  const linkNavigation = useRef(0)
  useEffect(() => () => { linkNavigation.current++ }, [page?.id, tabId])
  const openPage = useCallback((pageId: string, newTab?: boolean, blockId?: string) => {
    if (newTab) onOpenInNewTab(pageId, blockId)
    else onNavigatePage(pageId, blockId)
  }, [onNavigatePage, onOpenInNewTab])
  const openWorkspaceLink = useCallback((href: string, newTab?: boolean) => {
    const request = ++linkNavigation.current
    void window.topia.resolveWorkspaceLink(href).then(target => {
      if (request !== linkNavigation.current) return
      if (!target) { notify('找不到这个链接指向的页面或块'); return }
      if (!newTab) closePeek()
      openPage(target.pageId, newTab, target.blockId)
    }).catch(() => { if (request === linkNavigation.current) notify('无法打开工作区链接') })
  }, [closePeek, notify, openPage])

  const pickAsset = useCallback((kind?: Parameters<BlockEditorActions['onRequestUploadAsset']>[2]) => {
    const input = fileInputRef.current
    if (input) {
      input.accept = kind ? MEDIA_FILE_ACCEPT[kind] : ''
      input.click()
    }
  }, [])

  const currentPagePlainText = useMemo(() => {
    if (!page || !subtree) return ''
    const lines: string[] = []
    const visited = new Set<string>([page.id])
    const walk = (id: string) => {
      if (visited.has(id)) return
      const b = subtree.blocks[id]
      if (!b || !b.alive || b.type === 'page' || b.type === 'collection_view_page') return
      visited.add(id)
      const text = richTextToPlainText(b.properties.title).trim()
      if (text) lines.push(text)
      for (const cid of b.content) walk(cid)
    }
    for (const cid of page.content) walk(cid)
    return lines.join('\n')
  }, [page, subtree])

  const openInlineAi = useCallback(
    (request?: { blockId?: string; selectedText?: string }) => {
      if (!page || !subtree) return
      const pageTitle = richTextToPlainText(page.properties.title) || 'Untitled'
      setInlineAi({
        blockId: request?.blockId,
        selectedText: request?.selectedText ?? '',
        pageTitle,
        pageText: currentPagePlainText
      })
    },
    [page, subtree, currentPagePlainText]
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        const sel = window.getSelection()?.toString().trim() ?? ''
        openInlineAi({ selectedText: sel })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openInlineAi])

  const insertAiTextBelow = useCallback(
    async (afterBlockId: string | undefined, text: string) => {
      if (!page) return
      const parentBlock = afterBlockId ? subtree?.blocks[afterBlockId] : undefined
      const parentId = parentBlock?.parent_table === 'block' ? parentBlock.parent_id : page.id
      let cursorAfterId = afterBlockId
      const rawLines = text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)

      for (const line of rawLines) {
        let type: 'text' | 'header' | 'sub_header' | 'sub_sub_header' | 'bulleted_list' | 'numbered_list' | 'to_do' | 'quote' = 'text'
        let content = line
        let properties: Record<string, unknown> | undefined
        if (/^###\s+/.test(line)) {
          type = 'sub_sub_header'
          content = line.replace(/^###\s+/, '')
        } else if (/^##\s+/.test(line)) {
          type = 'sub_header'
          content = line.replace(/^##\s+/, '')
        } else if (/^#\s+/.test(line)) {
          type = 'header'
          content = line.replace(/^#\s+/, '')
        } else if (/^[-*]\s+\[([ xX])\]\s+/.test(line)) {
          const m = line.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/)!
          type = 'to_do'
          content = m[2]
          properties = { checked: [[m[1].toLowerCase() === 'x' ? 'Yes' : 'No']] }
        } else if (/^[-*]\s+/.test(line)) {
          type = 'bulleted_list'
          content = line.replace(/^[-*]\s+/, '')
        } else if (/^\d+\.\s+/.test(line)) {
          type = 'numbered_list'
          content = line.replace(/^\d+\.\s+/, '')
        } else if (/^>\s+/.test(line)) {
          type = 'quote'
          content = line.replace(/^>\s+/, '')
        }
        const created = await window.topia.createBlock({
          parentId,
          type,
          title: content,
          ...(properties ? { properties } : {}),
          ...(cursorAfterId ? { afterId: cursorAfterId } : {})
        })
        cursorAfterId = created.id
      }
    },
    [page, subtree]
  )

  const replaceAiBlock = useCallback(
    async (blockId: string, text: string) => {
      const lines = text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      if (lines.length === 0) return
      const [first, ...rest] = lines
      await window.topia.updateBlockProperties(blockId, {
        title: plainTextToRichText(first)
      })
      if (rest.length > 0) {
        await insertAiTextBelow(blockId, rest.join('\n'))
      }
    },
    [insertAiTextBelow]
  )

  const subtreeRef = useRef(subtree)
  subtreeRef.current = subtree
  const editorActions: BlockEditorActions = useMemo(
    () => ({
      convertSimpleTableToDatabase: (tableId: string) => window.topia.convertSimpleTableToDatabase(tableId),
      createSimpleTable: (input) => window.topia.createSimpleTable(input),
      editSimpleTable: (tableId, edit) => window.topia.editSimpleTable(tableId, edit),
      createBlock: (input) => window.topia.createBlock(input),
      createPage: (input) => window.topia.createPage(input),
      createReferencedSubpage: (input) => window.topia.createReferencedSubpage(input),
      createReferencedPage: (input) => window.topia.createReferencedPage(input),
      searchPageCreationLocations,
      onAskAi: (request) => openInlineAi(request),
      createDatabase: (input) => window.topia.createDatabase(input),
      listLinkedDatabaseSources: () => window.topia.listLinkedDatabaseSources(),
      insertLinkedDatabaseView: (input) => window.topia.insertLinkedDatabaseView(input),
      pasteDatabaseViewLink: (link, pageId, placement) => window.topia.pasteDatabaseViewLink(link, pageId, placement),
      updateBlockProperties: (id, patch) => window.topia.updateBlockProperties(id, patch),
      updateBlockFormat: async (id, patch) => {
        const restored = patch.toggle_collapsed === true && onCollapseRevealedBlock(id)
        if (restored) return restored
        const block = await window.topia.updateBlockFormat(id, patch)
        if (typeof patch.toggle_collapsed === 'boolean') onToggleSaved(block)
        return block
      },
      insertTypedDivider: id => window.topia.insertTypedDivider(id),
      applySlashBlockFormat: input => window.topia.applySlashBlockFormat(input),
      turnBlocksInto: (ids, type) => window.topia.turnBlocksInto(ids, type),
      convertLiteralToggle: id => window.topia.convertLiteralToggle(id),
      turnBlockInto: (id, newType, title, listFormat) => window.topia.turnBlockInto(id, newType, title, listFormat),
      ensureToggleChild: id => window.topia.ensureToggleChild(id),
      splitBlock: (id, before, after, expanded) => window.topia.splitBlock(id, before, after, expanded),
      lastColor: lastEditorColor,
      onRememberColor,
      formatTextRanges: async (ranges, mark, mode) => {
        await window.topia.formatTextRanges(ranges, mark, mode)
        if (page) await onRefreshFormattedPage(page.id)
      },
      replaceTextRange: (ids, start, end, inserted) => window.topia.replaceTextRange(ids, start, end, inserted),
      mergeBlocks: (src, tgt, merged) => window.topia.mergeBlocks(src, tgt, merged),
      editSelectedBlocks,
      registerBlockPageDrag,
      duplicateBlockAt: (id, target, zone) => window.topia.duplicateBlockAt(id, target, zone),
      duplicateBlock: (id) => window.topia.duplicateBlock(id),
      indentBlock: (id) => window.topia.indentBlock(id),
      outdentBlock: (id) => window.topia.outdentBlock(id),
      moveBlock: (input) => window.topia.moveBlock(input),
      wrapBlocksInColumns: (t, d, s) => window.topia.wrapBlocksInColumns(t, d, s),
      copySyncedLink: id => window.topia.copySyncedLink(id),
      createSyncedReference: (src, parentId, afterId) =>
        window.topia.createSyncedReference(src, parentId, afterId),
      trashBlock: (id) => window.topia.trashBlock(id),
      trashCopiedBlocks: (ids, records) => window.topia.trashCopiedBlocks(ids, records),
      batchTrashBlocks: (ids) => window.topia.batchTrashBlocks(ids),
      onUndo,
      onRedo,
      onOpenAttachment: (sourceUrl) => {
        void window.topia.openAsset(sourceUrl)
      },
      onDownloadAttachment: async sourceUrl => {
        if (await window.topia.downloadAsset(sourceUrl)) notify('已保存附件')
      },
      onReplaceAttachment: async (blockId, expectedSource, file) => {
        await window.topia.replaceBlockAttachment(blockId, expectedSource, {
          filename: file.name,
          mimeType: file.type,
          bytes: new Uint8Array(await file.arrayBuffer())
        })
      },
      onCopyLinkedImage: async image => {
        // Chromium can copy the displayed original even when the image host disallows canvas access.
        image.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        await new Promise(requestAnimationFrame)
        const rect = image.getBoundingClientRect()
        const left = Math.max(rect.left, 0), right = Math.min(rect.right, window.innerWidth)
        const top = Math.max(rect.top, 0), bottom = Math.min(rect.bottom, window.innerHeight)
        for (const v of [0.5, 0.85, 0.15]) {
          for (const u of [0.5, 0.15, 0.85]) {
            const x = left + (right - left) * u, y = top + (bottom - top) * v
            if (document.elementFromPoint(x, y) !== image) continue
            await window.topia.copyImageAt(x, y)
            notify('已复制图片')
            return
          }
        }
        throw new Error('未找到可见图片，请滚动到图片后重试')
      },
      onCopyImage: async png => {
        await window.topia.copyImage(png)
        notify('已复制图片')
      },
      onOpenExternalLink: (href) => {
        void window.topia.openExternalLink(href).then(opened => {
          if (!opened) notify('无法打开外部链接')
        }).catch(() => notify('无法打开外部链接'))
      },
      onSearchPages: searchMentionPages,
      resolvePageMentionIcons,
      pageMentionIconRevision: dbRefreshTick,
      resolveWorkspaceLink: href => window.topia.resolveWorkspaceLink(href),
      onOpenWorkspaceLink: openWorkspaceLink,
      onNotify: notify,
      onPasteImage: async (file, afterBlockId) => {
        const afterBlock = afterBlockId ? subtreeRef.current?.blocks[afterBlockId] : undefined
        const resolvedParentId = afterBlock?.parent_id ?? page?.id
        if (!resolvedParentId) return
        await pasteImageToParent(file, resolvedParentId, afterBlockId)
      },
      onRequestUploadAsset: (afterBlockId, beforeBlockId, kind) => {
        const anchorId = beforeBlockId ?? afterBlockId
        const anchor = anchorId ? subtreeRef.current?.blocks[anchorId] : undefined
        uploadTargetRef.current = {
          parentId: anchor?.parent_id ?? page?.id,
          afterBlockId,
          beforeBlockId
        }
        pickAsset(kind)
      },
      onRequestMoveTo,
      onRequestComment: (blockId) => {
        closeSidePeek()
        setCommentTargetId(blockId)
        setPageDrawer('comments')
      },
      onNavigatePage: openPage
    }),
    [closeSidePeek, dbRefreshTick, editSelectedBlocks, registerBlockPageDrag, lastEditorColor, notify, onCollapseRevealedBlock, onRefreshFormattedPage, onRememberColor, onToggleSaved, openPage, onRedo, onRequestMoveTo, onUndo, openWorkspaceLink, page?.id, pasteImageToParent, pickAsset]
  )

  useEffect(() => {
    if (!page) return
    const onPaste = (event: ClipboardEvent): void => {
      const data = event.clipboardData
      if (!data || !(event.target instanceof HTMLElement)) return
      const link = data.getData('text/plain')
      const target = event.target
      const editor = target.closest<HTMLElement>('[data-editor-page-id]')
      const header = target.matches('textarea[aria-label="Page title"]')
        ? target.closest<HTMLElement>('[data-page-header]') : null
      const atPage = target === document.body || target === document.documentElement ||
        Boolean(target.closest('[data-sidebar-page-id]'))
      // Search, code, equations and database cell inputs keep their own paste behavior.
      if (!header && !atPage && !(editor && (target === editor || target.closest('.ln-pm-editor') ||
        target.matches('[data-block-id], [tabindex="-1"]') && !target.closest('[data-database-view]')))) return
      const pageId = header?.dataset.pageHeader ?? editor?.dataset.editorPageId ?? peekRowId ?? page.id
      const anchor = editor ? target.closest<HTMLElement>('[data-block-id]') : null
      if (!link || !SYNCED_REFERENCE_PREFIXES.some(prefix => link.startsWith(prefix))) {
        // Focused text editors handle their own paste, including paste as plain text.
        if (page.format.page_locked || target.closest('input, textarea, [contenteditable=true]')) return
        const file = Array.from(data.files).find(file => imageMimeType(file.name, file.type) === SVG_MIME_TYPE) ?? embeddedSvgFile(data)
        if (!file) return
        event.preventDefault()
        event.stopPropagation()
        const block = anchor?.dataset.blockId ? subtreeRef.current?.blocks[anchor.dataset.blockId] : undefined
        void pasteImageToParent(file, block?.parent_id ?? pageId, block?.id).catch(error => notify(String(error)))
        return
      }
      event.preventDefault()
      event.stopPropagation()
      void window.topia.pasteSyncedLink(link, pageId, anchor?.dataset.blockId).catch((error: Error) => {
        editorActions.onNotify?.(error.message)
      })
    }
    document.addEventListener('paste', onPaste, true)
    return () => document.removeEventListener('paste', onPaste, true)
  }, [page, peekRowId, editorActions, pasteImageToParent, notify])

  const databaseActions: DatabaseActions = useMemo(
    () => ({
      listLinkedDatabaseSources: window.topia.listLinkedDatabaseSources,
      previewDatabaseRowMove: window.topia.previewDatabaseRowMove,
      moveDatabaseRows: window.topia.moveDatabaseRows,
      getDatabaseBundle: (collectionId, viewIds, viewBlockId) =>
        window.topia.getDatabaseBundle(collectionId, viewIds, viewBlockId),
      updateCollection: (collectionId, patch) =>
        window.topia.updateCollection(collectionId, patch),
      setDatabaseDefaultTemplate: (collectionId, viewId, templateId) =>
        window.topia.setDatabaseDefaultTemplate(collectionId, viewId, templateId),
      setDatabaseSubItems: window.topia.setDatabaseSubItems,
      setDatabaseDependencies: window.topia.setDatabaseDependencies,
      updateDatabaseDependencyScheduling: window.topia.updateDatabaseDependencyScheduling,
      updateDatabaseSubItemView: window.topia.updateDatabaseSubItemView,
      createRowForView: (viewId, options) => window.topia.createDatabaseRowForView(viewId, options),
      createTemplate: collectionId => window.topia.createDatabaseTemplate(collectionId),
      duplicateTemplate: window.topia.duplicateDatabaseTemplate,
      trashTemplate: window.topia.trashDatabaseTemplate,
      setTemplateRepeat: window.topia.setDatabaseTemplateRepeat,
      duplicateRows: (collectionId, rowIds, viewId) => window.topia.duplicateDatabaseRows(collectionId, rowIds, viewId),
      moveTableRow: (viewId, rowId, targetId, side) => window.topia.moveTableRow(viewId, rowId, targetId, side),
      moveGalleryCard: (viewId, rowId, targetId, side) => window.topia.moveGalleryCard(viewId, rowId, targetId, side),
      getGalleryContentPreviews: window.topia.getGalleryContentPreviews,
      updateGalleryLayout: window.topia.updateGalleryLayout,
      updateCalendarLayout: window.topia.updateCalendarLayout,
      updateTimelineLayout: window.topia.updateTimelineLayout,
      updateChartLayout: window.topia.updateChartLayout,
      moveBoardRow: (viewId, rowId, group, beforeId, expectedPropertyId, sourceGroup, subgroup) =>
        window.topia.moveBoardRow(viewId, rowId, group, beforeId, expectedPropertyId, sourceGroup, subgroup),
      updateRowProperties: (collectionId, changes, createRowIds, options) =>
        window.topia.updateDatabaseRowProperties(collectionId, changes, createRowIds, options),
      updateRowProperty: (rowBlockId, propertyId, value) =>
        window.topia.updateDatabaseRowProperty(rowBlockId, propertyId, value),
      setRelationLink: window.topia.setDatabaseRelationLink,
      updateRollup: window.topia.updateDatabaseRollup,
      renameProperty: window.topia.renameDatabaseProperty,
      updateFormula: window.topia.updateDatabaseFormula,
      setDatabaseButton: window.topia.setDatabaseButton,
      runDatabaseButton: window.topia.runDatabaseButton,
      deleteRows: (collectionId, rowIds) => window.topia.deleteDatabaseRows(collectionId, rowIds),
      deleteRow: (rowBlockId) => window.topia.trashBlock(rowBlockId),
      createAndSelectOption: (collectionId, propertyId, rowId, name) =>
        window.topia.createAndSelectDatabaseOption(collectionId, propertyId, rowId, name),
      createOption: window.topia.createDatabaseOption,
      updateOption: (collectionId, propertyId, optionId, edit) =>
        window.topia.updateDatabaseOption(collectionId, propertyId, optionId, edit),
      addProperty: (collectionId, prop, placement) => window.topia.addDatabaseProperty(collectionId, prop, placement),
      createRelationProperty: (srcId, targetId, name, dual, placement) =>
        window.topia.createRelationProperty(srcId, targetId, name, dual, placement),
      listCollections: () => window.topia.listCollections(),
      previewPropertyConversion: (collectionId, propertyId, targetType) =>
        window.topia.previewDatabasePropertyConversion(collectionId, propertyId, targetType),
      convertProperty: (collectionId, propertyId, targetType, allowLoss, expectedLossToken) =>
        window.topia.convertDatabaseProperty(collectionId, propertyId, targetType, allowLoss, expectedLossToken),
      duplicateProperty: (collectionId, propertyId, viewId) =>
        window.topia.duplicateDatabaseProperty(collectionId, propertyId, viewId),
      deleteProperty: (collectionId, propertyId) =>
        window.topia.deleteDatabaseProperty(collectionId, propertyId),
      setDatabaseViewPeekMode: (viewId, mode) => window.topia.setDatabaseViewPeekMode(viewId, mode),
      setTableFrozenColumn: (viewId, propertyId) => window.topia.setTableFrozenColumn(viewId, propertyId),
      updateTableGrouping: (viewId, patch) => window.topia.updateTableGrouping(viewId, patch),
      updateBoardSettings: (viewId, edit) => window.topia.updateBoardSettings(viewId, edit),
      updateDatabaseViewPropertyLayout: (viewId, edit) => window.topia.updateDatabaseViewPropertyLayout(viewId, edit),
      updateDatabaseViewAggregation: (viewId, propertyId, aggregation, expected) =>
        window.topia.updateDatabaseViewAggregation(viewId, propertyId, aggregation, expected),
      updateDatabaseViewSorts: (viewId, sorts, expected) =>
        window.topia.updateDatabaseViewSorts(viewId, sorts, expected),
      updateDatabaseViewFilter: (viewId, filter, expected) =>
        window.topia.updateDatabaseViewFilter(viewId, filter, expected),
      updateDatabaseViewColors: window.topia.updateDatabaseViewColors,
      updateDatabaseForm: window.topia.updateDatabaseForm,
      submitDatabaseForm: submitFormWithAttachments,
      attachmentActions: desktopAttachments,
      ensureDatabaseViewDateProperty: (viewId, chosenPropertyId) =>
        window.topia.ensureDatabaseViewDateProperty(viewId, chosenPropertyId),
      createView: (collectionId, viewBlockId, name, type) =>
        window.topia.createDatabaseView(collectionId, viewBlockId, name, type),
      updateView: (viewId, patch) => window.topia.updateDatabaseView(viewId, patch),
      moveView: (viewBlockId, viewId, targetId, side) => window.topia.moveDatabaseView(viewBlockId, viewId, targetId, side),
      duplicateView: (viewBlockId, viewId) => window.topia.duplicateDatabaseView(viewBlockId, viewId),
      copyRecordLink: async rowId => {
        await navigator.clipboard.writeText(workspaceLink({ pageId: rowId }))
        notify('已复制记录链接')
      },
      toggleRecordFavorite: window.topia.toggleFavorite,
      copyViewLink: async (viewBlockId, viewId) => {
        await window.topia.copyDatabaseViewLink(viewBlockId, viewId)
        notify('已复制视图链接')
      },
      setViewSidebarPin: window.topia.setDatabaseViewSidebarPin,
      deleteView: (viewBlockId, viewId) =>
        window.topia.deleteDatabaseView(viewBlockId, viewId),
      onOpenRow: (rowId, mode, newTab, source) => {
        if (newTab) { onOpenInNewTab(rowId); return }
        if (mode === 'full') {
          peekOrigin.current = null
          setPeek(null)
          onNavigatePage(rowId)
        } else {
          const opener = document.activeElement
          if (opener instanceof HTMLElement && !opener.closest('[data-record-peek]')) peekOrigin.current = opener
          if (mode === 'side') setPageDrawer(null)
          setPeek({ id: ++peekSequence.current, rowId, mode, source })
        }
      }
    }),
    [notify, onNavigatePage, onOpenInNewTab]
  )

  const renderCollectionView = (block: BlockRecord) => (
    <DatabaseContainer
      viewBlock={block}
      fullPage={block.id === page?.id}
      initialViewId={selectedDatabaseViews[block.id]}
      onSelectView={onSelectDatabaseView}
      dateViewAnchors={dateViewAnchors}
      onDateViewNavigate={onDateViewNavigate}
      viewportScope={tabId ?? undefined}
      viewports={databaseViewports}
      pageScroller={block.id === page?.id ? pageScroller : undefined}
      restoreViewportTop={!searchBlockId}
      refreshSignal={dbRefreshTick}
      actions={databaseActions}
    />
  )

  if (!page || !subtree) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-muted)]">
        <FileText size={32} className="mb-2 opacity-40" />
        <p className="text-[14px]">在左侧选择一个页面，或新建一页开始写作</p>
      </main>
    )
  }

  const isFullWidth = workspaceStyle.fullWidth
  const pageInsets = isDatabasePage ? 'px-4 sm:px-8'
    : `px-6 sm:px-12 ${isFullWidth ? 'max-w-[1160px]' : 'max-w-[780px]'}`
  const titleGutter = isDatabasePage ? '' : 'pl-12'
  const isSmallText = workspaceStyle.smallText
  const outlineHidden = !workspaceStyle.showOutline
  const isLocked = Boolean(page.format.page_locked)
  const isFavorite = Boolean(page.format.is_favorite)
  const pageFont: PageFont = workspaceStyle.font

  const fontStyleVar =
    pageFont === 'serif'
      ? 'var(--font-serif)'
      : pageFont === 'mono'
        ? 'var(--font-mono)'
        : 'var(--font-sans)'

  const handleAddComment = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const text = commentDraft.trim()
    if (!text || !activeCommentBlockId) return
    await window.topia.addComment(activeCommentBlockId, text)
    setCommentDraft('')
    setComments(await window.topia.listComments(activeCommentBlockId))
  }

  const unresolvedCount = comments.filter((c) => !c.resolved).length

  const dropPageId = (event: React.DragEvent): string | undefined => {
    const target = event.target instanceof Element ? event.target : null
    return target?.closest<HTMLElement>('[data-editor-page-id]')?.dataset.editorPageId
      ?? target?.closest<HTMLElement>('[data-page-header]')?.dataset.pageHeader
      ?? (target?.closest('[data-page-find-scope="peek"]') ? peekRowId ?? undefined : undefined)
  }

  return (
    <main ref={workspace}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        } else if (e.dataTransfer.types.some(type => ['text/html', 'text/uri-list', SVG_MIME_TYPE].includes(type))) {
          // The payload of a browser drag is available only on drop.
          e.preventDefault()
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDropCapture={(e) => {
        if (e.dataTransfer.files.length) return
        const svg = embeddedSvgFile(e.dataTransfer)
        if (!svg) return
        e.preventDefault()
        e.stopPropagation()
        setDragOver(false)
        if (!isLocked) void handleUploadFiles([svg], dropPageId(e)).catch(error => notify(String(error)))
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
          setDragOver(false)
          void handleUploadFiles(e.dataTransfer.files, dropPageId(e)).catch(error => notify(String(error)))
        }
      }}
      className={`relative flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] ${
        dragOver ? 'ring-2 ring-[var(--accent-blue)] ring-inset' : ''
      }`}
    >
      <div data-page-navigation="" className="flex h-10 shrink-0 items-center gap-3 pr-4 pl-[5px] text-[13px]">
        <PageBreadcrumbs key={page.id} page={page} path={breadcrumbs} onNavigate={openPage} />

        <div className="relative flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => togglePageDrawer('ai')}
            title={t('Topia AI 侧边栏（⌘J 唤起内联写作）', 'Topia AI Sidebar (⌘J for inline AI)')}
            className={`flex h-7 items-center gap-1 rounded px-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-hover)] ${
              aiSidebarOpen ? 'bg-[var(--bg-active)] text-[var(--accent-blue)]' : 'text-[var(--accent-blue)]'
            }`}
          >
            <Sparkles size={14} />
            <span>AI</span>
          </button>

          <WebShare key={page.id} pageId={page.id} views={selectedDatabaseViews} onSettings={onShareSettings}/>
          {pluginUi.topbarButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                setPageDrawer(null)
                btn.onClick()
              }}
              title={btn.title ?? btn.label}
              className="flex h-7 items-center gap-1 rounded px-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>{btn.label}</span>
            </button>
          ))}



          <button
            type="button"
            onClick={() => togglePageDrawer('comments')}
            title={t('页面评论', 'Page comments')}
            className={`flex h-7 items-center gap-1 rounded px-1.5 text-[12px] hover:bg-[var(--bg-hover)] ${
              commentsOpen ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            <MessageSquare size={14} />
            {unresolvedCount > 0 && <span>{unresolvedCount}</span>}
          </button>

          <button
            type="button"
            onClick={() => onToggleFavorite(page.id)}
            title={isFavorite ? t('取消收藏', 'Remove from Favorites') : t('加入收藏夹', 'Add to Favorites')}
            className={`flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--bg-hover)] ${
              isFavorite ? 'text-amber-500' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Star size={15} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setStyleMenuOpen((v) => !v)
            }}
            title={t('页面操作', 'Page actions')}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <MoreHorizontal size={16} />
          </button>

          {/* Page Actions Popover */}
          {styleMenuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-9 right-0 z-40 w-[220px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 text-[12.5px] shadow-xl"
            >
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() =>
                    void window.topia.updateBlockFormat(page.id, {
                      page_locked: !isLocked
                    })
                  }
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2">
                    {isLocked ? <Unlock size={13} /> : <Lock size={13} />}
                    <span>{isLocked ? t('解锁页面', 'Unlock page', true) : t('锁定页面', 'Lock page', true)}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {isLocked ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>

              <div className="mt-2 space-y-0.5 border-t border-[var(--border-subtle)] pt-2">
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={() => {
                    onUndo()
                    setStyleMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  <span className="flex items-center gap-2">
                    <Undo2 size={13} /> {t('撤销', 'Undo', true)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">⌘Z</span>
                </button>
                <button
                  type="button"
                  disabled={!canRedo}
                  onClick={() => {
                    onRedo()
                    setStyleMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  <span className="flex items-center gap-2">
                    <Redo2 size={13} /> {t('重做', 'Redo', true)}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">⌘⇧Z</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStyleMenuOpen(false)
                    togglePageDrawer('history')
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                >
                  <Clock size={13} />
                  <span>{t('页面历史', 'Page history', true)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStyleMenuOpen(false)
                    void window.topia.exportPageMarkdown(
                      page.id,
                      richTextToPlainText(page.properties.title) || 'Untitled'
                    )
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                >
                  <Download size={13} />
                  <span>{t('导出为 Markdown', 'Export as Markdown', true)}</span>
                </button>
                {page.parent_table === 'collection' && <button type="button"
                  onClick={() => {
                    setStyleMenuOpen(false)
                    void window.topia.duplicateBlock(page.id).then(copy => onNavigatePage(copy.id))
                      .catch(reason => editorActions.onNotify?.(String(reason)))
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-[var(--bg-hover)]">
                  <Copy size={13} aria-hidden />
                  <span>{recordBundle?.collection.template_pages.includes(page.id) ? t('复制模板', 'Duplicate template', true) : t('复制记录', 'Duplicate record', true)}</span>
                </button>}
                <button
                  type="button"
                  onClick={() => {
                    setStyleMenuOpen(false)
                    onTrashPage(page.id)
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-[var(--accent-red)] hover:bg-[var(--bg-hover)]"
                >
                  <Trash2 size={13} />
                  <span>{t('移至回收站', 'Move to Trash', true)}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {recordBundle?.collection.template_pages.includes(page.id) && (
        <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-5 py-1.5 text-xs text-[var(--text-secondary)]">
          {t(`正在编辑「${recordBundle.collection.name}」中的模板`, `Editing a template in ${recordBundle.collection.name}`, true)}
        </div>
      )}

      <PageFindController key={JSON.stringify([tabId, page.id, peekRowId, peek?.mode])} workspace={workspace} />

      {/* Main content and right-side panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div data-page-find-pane="" className="relative flex min-w-0 flex-1">
          <div ref={pageScroller} data-page-find-scope="page"
            onScroll={event => { if (pageScrollKey && scrollReady.current) scrollPositions.set(pageScrollKey, event.currentTarget.scrollTop) }}
            style={{ fontFamily: fontStyleVar }}
            className={`topia-scroller flex min-w-0 flex-1 flex-col overflow-y-auto ${isSmallText ? 'text-[13.5px]' : ''}`}
          >
            <div data-workspace-cover-frame="" className={`mx-auto w-full shrink-0 ${pageInsets}`}>
              <div ref={setCoverHost} data-workspace-cover-slot="" className={titleGutter} />
            </div>

            <div data-workspace-page-intro="" data-has-cover={Boolean(page.format.page_cover) || undefined}
              className={`mx-auto flex w-full min-w-0 shrink-0 flex-col pt-5 ${pageInsets}`}
            >
              <div className={`min-w-0 ${isDatabasePage ? 'mb-3' : titleGutter}`}>
                <PageHeader key={page.id} page={page} coverHost={coverHost} focusBody={() => {
                  const body = databaseBody.current
                  if (body) {
                    const target = body.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')
                      ?? body.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
                    target?.focus()
                  } else return editorRef.current?.focusFirstOrCreateBlock()
                }}>
                  {!isDatabasePage && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void window.topia
                            .createPage({
                              parentId: page.id,
                              parentTable: 'block',
                              title: '',
                              icon: '📄'
                            })
                            .then((created) => onNavigatePage(created.id))
                        }}
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <FilePlus2 size={13} /> New sub-page
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void window.topia.createDatabase({
                            parentId: page.id,
                            parentTable: 'block',
                            name: 'Tasks',
                            inline: true
                          })
                        }}
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Table2 size={13} /> Add database
                      </button>
                    </>
                  )}
                </PageHeader>

                <RecordProperties key={`properties-${page.id}`} row={page} bundle={recordBundle} onOpenRelatedRow={openPage} />
                <RecordTemplatePicker subtree={subtree} bundle={recordBundle} />

                {/* Backlinks pill */}
                {backlinks.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                    <Link2 size={12} />
                    <span>{backlinks.length} backlink(s):</span>
                    {backlinks.map((bl) => (
                      <button
                        key={bl.id}
                        type="button"
                        onClick={event => openPage(bl.id, requestsNewTab(event), bl.blockId)}
                        onAuxClick={event => { if (event.button === 1) openPage(bl.id, true, bl.blockId) }}
                        className="inline-flex items-center gap-1 rounded bg-[var(--bg-badge)] px-1.5 py-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        {bl.icon && <span><PageIcon value={bl.icon} /></span>}
                        <span data-page-find-text="">{bl.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Full-page Database OR Route A Block Editor with Inline Databases */}
              {isDatabasePage && <div ref={databaseBody} className="w-full min-w-0">{renderCollectionView(page)}</div>}
            </div>
            {(!isDatabasePage || page.content.length > 0) && (
              <BlockEditor
                contentClassName={isDatabasePage ? pageInsets : `${pageInsets} pt-3`}
                ref={editorRef}
                subtree={subtree}
                readOnly={isLocked}
                actions={editorActions}
                renderCollectionView={renderCollectionView}
              />
            )}
          </div>

        </div>

        {peek && (
          <RecordPeek
            key={peek.id}
            rowId={peek.rowId}
            mode={peek.mode}
            source={peek.source}
            onStep={rowId => setPeek(current => current?.id === peek.id ? { ...current, rowId } : current)}
            sideWidth={recordPeekWidth}
            onResizeSide={onResizeRecordPeek}
            onPasteImageToParent={pasteImageToParent}
            refreshSignal={dbRefreshTick}
            editorActions={editorActions}
            renderCollectionView={renderCollectionView}
            onUploadFilesToParent={(parentId, afterBlockId, beforeBlockId, kind) => {
              uploadTargetRef.current = { parentId, afterBlockId, beforeBlockId }
              pickAsset(kind)
            }}
            onOpenFullPage={(rowId, newTab) => {
              if (newTab) { onOpenInNewTab(rowId); return }
              peekOrigin.current = null
              setPeek(null)
              onNavigatePage(rowId)
            }}
            onClose={closePeek}
          />
        )}

        {/* Collapsible Page Version History Drawer */}
        {historyOpen && page && (
          <PageHistoryDrawer
            pageId={page.id}
            refreshTick={dbRefreshTick}
            onClose={() => setPageDrawer(null)}
          />
        )}

        {/* Collapsible Topia AI Right Sidebar Drawer */}
        {aiSidebarOpen && workspacePath && page && (
          <AiSidebarDrawer
            key={workspacePath}
            workspacePath={workspacePath}
            currentPageId={page.id}
            currentPageTitle={richTextToPlainText(page.properties.title) || 'Untitled'}
            currentPageText={currentPagePlainText}
            onNavigatePage={(targetPageId, blockId) => openPage(targetPageId, false, blockId)}
            onInsertToPage={(text) => insertAiTextBelow(undefined, text)}
            onClose={() => setPageDrawer(null)}
          />
        )}

        {/* Active Plugin Panel Drawer */}
        {activePluginPanel && !pageDrawer && (
          <PluginPanelDrawer panel={activePluginPanel} onClose={closeActivePluginPanel} />
        )}

        {/* Collapsible Page Comments Drawer */}
        {commentsOpen && (
          <aside className="flex w-[300px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5 text-[13px] font-semibold">
              <span>Comments ({comments.length})</span>
              <button
                type="button"
                onClick={() => setPageDrawer(null)}
                className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              >
                <X size={14} />
              </button>
            </div>

            <div className="topia-scroller flex-1 space-y-2 overflow-y-auto p-3">
              {comments.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                  暂无本地批注
                </div>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[12.5px] ${
                      c.resolved ? 'opacity-55' : ''
                    }`}
                  >
                    <div className="selectable-text whitespace-pre-wrap text-[var(--text-primary)]">
                      {c.text}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>{new Date(c.created_time).toLocaleString()}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void window.topia.resolveComment(c.id, !c.resolved).then(async () => {
                            setComments(await window.topia.listComments(page.id))
                          })
                        }}
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Check size={11} />
                        <span>{c.resolved ? 'Reopen' : 'Resolve'}</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => void handleAddComment(e)}
              className="flex items-center gap-1.5 border-t border-[var(--border-subtle)] p-2.5"
            >
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Add a comment..."
                className="selectable-text w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="发送评论"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent-blue)] text-white"
              >
                <Send size={13} />
              </button>
            </form>
          </aside>
        )}
      </div>

      {/* Subtle bottom toast */}
      {toastMessage && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-[var(--text-primary)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--bg-canvas)] shadow-lg">
          {toastMessage}
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const { parentId, afterBlockId, beforeBlockId } = uploadTargetRef.current
          void handleUploadFiles(e.target.files, parentId, afterBlockId, beforeBlockId).catch(error => notify(String(error)))
          uploadTargetRef.current = {}
          e.target.value = ''
        }}
      />
      <InlineAiModal
        context={inlineAi}
        onClose={() => setInlineAi(null)}
        onReplaceBlock={replaceAiBlock}
        onInsertBelow={insertAiTextBelow}
      />
    </main>
  )
})
