import { SIMPLE_TABLE_TEXT, restoreTableSelection, snapshotTableSelection, snapshotTableText } from './blocks/SimpleTableText.js'
import { canCutSelectedBlocksLosslessly, writeSelectedBlockClipboard } from './rich-text/selected-block-clipboard.js'
import { writeRichClipboard } from './rich-text/clipboard.js'
import { firstTransferredImage } from './rich-text/clipboard-image.js'
import { readEditorPaste } from './rich-text/RichTextEditor.js'
import { bindRangeHistory } from './range-history.js'
import { WritingFocusTree, type WritingFocus } from './WritingFocusTree.js'
import { blockTypeShortcut, isMacPlatform } from './rich-text/block-shortcuts.js'
import { usePageMentionIcons, type ResolvePageMentionIcons } from './rich-text/page-mention-icons.js'
import { forwardRef, startTransition, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useOptimistic, useRef, useState, type ReactNode } from 'react'
import {
  DATABASE_VIEW_REFERENCE_PREFIXES,
  parseWorkspaceLink,
  pageLinkTarget,
  pageMentionLabel,
  requestsNewTab,
  workspaceLink,
  isInlineSubpage,
  mediaColumnLayout,
  HEADING_TYPES,
  TOGGLE_HEADING_TYPES,
  isToggleBlock,
  literalTogglePrefix,
  plainTextToRichText,
  richTextToPlainText,
  simpleTableCell,
  type BlockFormat,
  type BlockDropPlacement,
  type BlockProperties,
  type BlockRecord,
  type BlockSelectionCommand,
  type BlockSubtree,
  type BlockType,
  type ClipboardParagraph,
  type CreateReferencedPageInput,
  type CreateReferencedSubpageInput,
  type CreateReferencedSubpageResult,
  type PageCreationLocation,
  type DatabaseViewPastePlacement,
  type InsertLinkedDatabaseInput,
  type LinkedDatabaseSource,
  type RichText,
  type SlashBlockFormatInput,
  type SimpleTableEdit,
  type SearchHit,
  type TextFormatRange,
  type TextFormatMark,
  type TextFormatMode,
  type ViewType
} from '@topia/core/shared'
import { BlockSiblings, type BlockNodeCallbacks } from './blocks/BlockNode.js'
import { useBlockDrag, type BlockDragSelection, type BlockPageDrag } from './blocks/use-block-drag.js'
import { verticalDragScroll, type DragPoint } from './drag-scroll.js'
import { BlockActionMenu } from './menus/BlockActionMenu.js'
import { BubbleMenu, SelectionLinkMenu } from './menus/BubbleMenu.js'
import { MentionMenu } from './menus/MentionMenu.js'
import { PageCreationPicker } from './menus/PageCreationPicker.js'
import { inlineDatabaseViews, SlashMenu, type SlashCommandItem } from './menus/SlashMenu.js'
import { DateMentionMenu } from './menus/DateMentionMenu.js'
import { InlineEmojiMenu } from './menus/InlineEmojiMenu.js'
import { BookmarkMenu } from './menus/BookmarkMenu.js'
import { LinkedDatabasePicker } from './menus/LinkedDatabasePicker.js'
import { findOutlineHeading, outlineHeadingLevel, PageOutline, type OutlineHeading } from './menus/PageOutline.js'
import type {
  DateTriggerInfo,
  MentionTriggerInfo,
  RichTextEditorHandle,
  SelectionBubbleInfo,
  SlashTriggerInfo
} from './rich-text/RichTextEditor.js'
import type { RangeDirection } from './rich-text/keyboard-movement.js'
import { useCharacterHighlight } from './rich-text/use-character-highlight.js'
import { pastedLinkTarget, type ResolveWorkspaceLink } from './rich-text/paste-link.js'
import { inlineMarks, rangeMarkState, rangeShortcut, type MixedMarks } from './rich-text/range-format.js'
import { characterRange, editorRows, type RangePart } from './rich-text/block-range.js'
import { concatRichText } from './rich-text/serializer.js'
import type { EditorColor } from './rich-text/schema.js'
import { restoreNativeSelection, selectionOffsets, snapshotNativeSelection, type TextSelectionSnapshot } from './rich-text/selection-snapshot.js'

type SelectionPoint = { id: string; offset: number }
type BlockPickerTarget = { anchorId: string; anchor: () => DOMRect; range?: SlashTriggerInfo; above?: boolean }
export type BlockSelectionSnapshot =
  | { kind: 'text' | 'code'; id: string; selection: TextSelectionSnapshot }
  | { kind: 'cell'; rowId: string; columnId: string; selection: TextSelectionSnapshot }
  | { kind: 'range'; anchor: SelectionPoint; head: SelectionPoint; parts: Pick<RangePart, 'id' | 'from' | 'to' | 'text'>[] }
  | { kind: 'blocks'; ids: string[]; anchor: string; head: string }

export interface BlockEditorHandle {
  focusFirstOrCreateBlock: () => Promise<void>
  snapshotSelection: (active: Element) => BlockSelectionSnapshot | undefined
  restoreSelection: (snapshot: BlockSelectionSnapshot) => void
}

export interface BlockEditorActions {
  createBlock: (input: {
    parentId: string
    type: BlockType
    title?: string
    properties?: BlockProperties
    format?: BlockFormat
    beforeId?: string
    afterId?: string
  }) => Promise<BlockRecord>
  convertSimpleTableToDatabase: (tableId: string) => Promise<BlockRecord>
  createSimpleTable: (input: { parentId: string; beforeId?: string; afterId?: string; replaceBlockId?: string }) => Promise<BlockRecord>
  editSimpleTable: (tableId: string, edit: SimpleTableEdit) => Promise<BlockRecord>
  createPage: (input: {
    parentId: string
    parentTable: 'block'
    title?: string
    icon?: string
    beforeId?: string
    afterId?: string
  }) => Promise<BlockRecord>
  createReferencedSubpage?: (input: CreateReferencedSubpageInput) => Promise<CreateReferencedSubpageResult>
  createReferencedPage?: (input: CreateReferencedPageInput) => Promise<CreateReferencedSubpageResult>
  searchPageCreationLocations?: (query: string) => Promise<PageCreationLocation[]>
  onAskAi?: (request: { blockId: string; selectedText: string }) => void
  createDatabase?: (input: {
    parentId: string
    parentTable: 'block'
    name?: string
    inline?: boolean
    initialViewType?: ViewType
    beforeId?: string
    afterId?: string
  }) => Promise<unknown>
  listLinkedDatabaseSources?: () => Promise<LinkedDatabaseSource[]>
  insertLinkedDatabaseView?: (input: InsertLinkedDatabaseInput) => Promise<unknown>
  pasteDatabaseViewLink?: (link: string, pageId: string, placement?: DatabaseViewPastePlacement) => Promise<BlockRecord>
  updateBlockProperties: (blockId: string, patch: BlockProperties) => Promise<BlockRecord>
  updateBlockFormat: (blockId: string, patch: BlockFormat) => Promise<BlockRecord>
  applySlashBlockFormat: (input: SlashBlockFormatInput) => Promise<BlockRecord>
  insertTypedDivider: (blockId: string) => Promise<BlockRecord>
  turnBlocksInto: (blockIds: string[], type: BlockType) => Promise<void>
  convertLiteralToggle?: (blockId: string) => Promise<BlockRecord>
  turnBlockInto: (blockId: string, newType: BlockType, title?: RichText, listFormat?: 'letters') => Promise<BlockRecord>
  ensureToggleChild: (blockId: string) => Promise<BlockRecord>
  splitBlock: (blockId: string, before: RichText, after: RichText, toggleExpanded?: boolean) => Promise<BlockRecord>
  formatTextRanges: (ranges: TextFormatRange[], mark: TextFormatMark, mode: TextFormatMode) => Promise<void>
  lastColor?: EditorColor
  onRememberColor?: (color: EditorColor) => void
  replaceTextRange: (blockIds: string[], startOffset: number, endOffset: number, inserted: string | ClipboardParagraph[]) => Promise<BlockRecord>
  mergeBlocks: (sourceId: string, targetId: string, merged: RichText) => Promise<BlockRecord>
  editSelectedBlocks: (pageId: string, ids: string[], command: BlockSelectionCommand, revealedToggleIds?: string[]) => Promise<string[]>
  duplicateBlockAt: (id: string, targetId: string, zone: BlockDropPlacement) => Promise<BlockRecord>
  duplicateBlock: (blockId: string) => Promise<BlockRecord>
  indentBlock: (blockId: string) => Promise<BlockRecord | undefined>
  outdentBlock: (blockId: string) => Promise<BlockRecord | undefined>
  moveBlock: (input: {
    blockId: string
    targetParentId: string
    targetParentTable: 'block'
    afterId?: string
    beforeId?: string
    expandToggle?: boolean
  }) => Promise<BlockRecord>
  wrapBlocksInColumns: (
    targetBlockId: string,
    draggedBlockId: string,
    side: 'left' | 'right'
  ) => Promise<void>
  copySyncedLink?: (id: string) => Promise<void>
  createSyncedReference: (
    sourceSyncedBlockId: string,
    parentId: string,
    afterId?: string
  ) => Promise<BlockRecord>
  trashBlock: (blockId: string) => Promise<void>
  trashCopiedBlocks: (rootIds: string[], snapshot: BlockRecord[]) => Promise<void>
  batchTrashBlocks?: (blockIds: string[]) => Promise<void>
  onUndo?: () => void
  onRedo?: () => void
  onOpenAttachment?: (sourceUrl: string) => void
  onDownloadAttachment?: (sourceUrl: string) => Promise<void>
  onReplaceAttachment?: (blockId: string, expectedSource: string, file: File) => Promise<void>
  onCopyLinkedImage?: (image: HTMLImageElement) => Promise<void>
  onCopyImage?: (png: Uint8Array) => Promise<void>
  onPasteImage?: (file: File, afterBlockId?: string) => Promise<void>
  onSearchPages?: (query: string) => Promise<SearchHit[]>
  onNotify?: (message: string) => void
  registerBlockPageDrag?: (drag: BlockPageDrag) => () => void
  onRequestUploadAsset: (afterBlockId?: string, beforeBlockId?: string, kind?: 'image' | 'video' | 'pdf' | 'audio') => void
  onRequestMoveTo?: (blockId: string, selection: { pageId: string; ids: string[]; pagesOnly: boolean; revealedToggleIds: string[] }) => void
  onRequestComment?: (blockId: string) => void
  onNavigatePage: (pageId: string, newTab?: boolean) => void
  resolveWorkspaceLink?: ResolveWorkspaceLink
  pageMentionIconRevision?: number
  resolvePageMentionIcons?: ResolvePageMentionIcons
  onOpenExternalLink?: (href: string) => void
  onOpenWorkspaceLink?: (href: string, newTab?: boolean) => void
}

interface BlockEditorProps {
  contentClassName?: string
  subtree: BlockSubtree
  readOnly?: boolean
  actions: BlockEditorActions
  renderCollectionView?: (block: BlockRecord) => ReactNode
}

function isListItem(type: BlockType): boolean {
  return type === 'bulleted_list' || type === 'numbered_list' || type === 'to_do'
}

const TEXT_EDITABLE_TYPES = new Set<BlockType>([
  'text',
  ...HEADING_TYPES,
  'bulleted_list',
  'numbered_list',
  'to_do',
  'toggle',
  ...TOGGLE_HEADING_TYPES,
  'callout',
  'quote'
])

interface CharacterPoint { row: HTMLElement; offset: number }
interface DirectedRange { anchor: CharacterPoint; head: CharacterPoint }

function selectionDirection(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>): RangeDirection | undefined {
  if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
  switch (event.key) {
    case 'ArrowLeft': return 'left'
    case 'ArrowRight': return 'right'
    case 'ArrowUp': return 'up'
    case 'ArrowDown': return 'down'
  }
}

// A rendered column or non-text container delimits its own run of paragraphs.
// Nested lists and expanded text toggles stay in document order.
function selectionScope(row: HTMLElement, blocks: BlockSubtree['blocks']) {
  for (let node = row.parentElement; node; node = node.parentElement) {
    if (node.hasAttribute('data-block-editor') || node.hasAttribute('data-selection-column')) return node
    const id = node.dataset.blockId
    if (id && !TEXT_EDITABLE_TYPES.has(blocks[id]?.type)) return node
  }
  return null
}

function revealCharacterHead(row: HTMLElement, handle: RichTextEditorHandle, offset: number, goalX: number | null) {
  const doc = row.ownerDocument
  const win = doc.defaultView
  const caret = handle.caretRectAt(offset, goalX ?? undefined)
  if (!win || !caret || caret.bottom <= caret.top) return

  const page = doc.scrollingElement ?? doc.documentElement
  let scroller: Element | undefined
  let top = 0, bottom = win.innerHeight
  for (let el = row.parentElement; el && el !== page; el = el.parentElement) {
    const overflow = win.getComputedStyle(el).overflowY
    if (!scroller && el.scrollHeight > el.clientHeight && /^(auto|scroll|overlay)$/.test(overflow)) scroller = el
    // Ancestors outside the scrollport may clip it (for example, a drawer).
    if (!scroller || !overflow || overflow === 'visible') continue
    const edge = el.getBoundingClientRect().top + el.clientTop
    top = Math.max(top, edge)
    bottom = Math.min(bottom, edge + el.clientHeight)
  }
  scroller ??= page
  if (top >= bottom || scroller.scrollHeight <= scroller.clientHeight) return
  if (caret.top <= top && caret.bottom >= bottom) return
  const delta = caret.top < top ? Math.floor(caret.top - top)
    : caret.bottom > bottom ? Math.ceil(caret.bottom - bottom) : 0
  if (delta) scroller.scrollBy({ top: delta, behavior: 'instant' })
}

function flattenVisibleEditableIds(
  rootId: string,
  blocks: Record<string, BlockRecord>,
  out: string[] = [],
  visiting: Set<string> = new Set()
): string[] {
  if (visiting.has(rootId)) return out
  const root = blocks[rootId]
  if (!root || !root.alive) return out
  visiting.add(rootId)

  for (const childId of root.content) {
    if (visiting.has(childId)) continue
    const child = blocks[childId]
    if (!child || !child.alive) continue
    if (TEXT_EDITABLE_TYPES.has(child.type)) {
      out.push(child.id)
    }
    if (child.type !== 'page' && !(isToggleBlock(child.type) && child.format.toggle_collapsed)) {
      if (child.type === 'synced_reference' && child.format.synced_source_id) {
        if (!visiting.has(child.format.synced_source_id)) {
          flattenVisibleEditableIds(child.format.synced_source_id, blocks, out, visiting)
        }
      } else {
        flattenVisibleEditableIds(child.id, blocks, out, visiting)
      }
    }
  }
  visiting.delete(rootId)
  return out
}

function collectHeadings(
  rootId: string,
  blocks: Record<string, BlockRecord>,
  out: OutlineHeading[] = [],
  visiting: Set<string> = new Set()
): OutlineHeading[] {
  if (visiting.has(rootId)) return out
  const root = blocks[rootId]
  if (!root || !root.alive) return out
  visiting.add(rootId)
  for (const childId of root.content) {
    if (visiting.has(childId)) continue
    const child = blocks[childId]
    if (!child || !child.alive) continue
    const level = outlineHeadingLevel(child.type)
    if (level) out.push({ id: child.id, level, text: richTextToPlainText(child.properties.title) })
    if (child.type !== 'page' && child.type !== 'collection_view_page' && child.type !== 'collection_view') {
      collectHeadings(child.id, blocks, out, visiting)
    }
  }
  visiting.delete(rootId)
  return out
}

export const BlockEditor = forwardRef<BlockEditorHandle, BlockEditorProps>(function BlockEditor(
  { subtree: committedSubtree, readOnly, actions, renderCollectionView, contentClassName },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [optimisticSubtree, showToggle] = useOptimistic(committedSubtree, (current, { id, collapsed }: { id: string; collapsed: boolean }) => {
    const block = current.blocks[id]
    if (!block?.alive || !isToggleBlock(block.type) || Boolean(block.format.toggle_collapsed) === collapsed) return current
    const next = { ...block, format: { ...block.format, toggle_collapsed: collapsed } }
    return { ...current, blocks: { ...current.blocks, [id]: next } }
  })
  usePageMentionIcons(containerRef, actions.resolvePageMentionIcons, optimisticSubtree.root.id, actions.pageMentionIconRevision)
  // Outline navigation and locked-page disclosure are local to this editor.
  const [readingToggles, setReadingToggles] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  useEffect(() => setReadingToggles(previous => previous.size ? new Map() : previous), [optimisticSubtree.root.id, readOnly])
  const { subtree, revealedToggleIds } = useMemo(() => {
    let blocks = optimisticSubtree.blocks
    const revealedToggleIds: string[] = []
    for (const [id, collapsed] of readingToggles) {
      const block = blocks[id]
      if (!block?.alive || !isToggleBlock(block.type) || Boolean(block.format.toggle_collapsed) === collapsed) continue
      if (blocks === optimisticSubtree.blocks) blocks = { ...blocks }
      blocks[id] = { ...block, format: { ...block.format, toggle_collapsed: collapsed } }
      if (!collapsed) revealedToggleIds.push(id)
    }
    return { subtree: blocks === optimisticSubtree.blocks ? optimisticSubtree : { ...optimisticSubtree, blocks }, revealedToggleIds }
  }, [optimisticSubtree, readingToggles])
  const [outlineTarget, setOutlineTarget] = useState<string>()
  const handlesRef = useRef<Map<string, RichTextEditorHandle>>(new Map())
  const [pendingFocus, setPendingFocus] = useState<(WritingFocus & { version?: number; owner?: Element | null; targetType?: BlockType }) | null>(null)
  

  const [bubbleInfo, setBubbleInfo] = useState<SelectionBubbleInfo | null>(null)
  const [slashInfo, setSlashInfo] = useState<SlashTriggerInfo | null>(null)
  const [dateTarget, setDateTarget] = useState<DateTriggerInfo | null>(null)
  const [pageLinkPicker, setPageLinkPicker] = useState<BlockPickerTarget>()
  const [bookmarkPicker, setBookmarkPicker] = useState<BlockPickerTarget>()
  const [emojiPicker, setEmojiPicker] = useState<BlockPickerTarget>()
  const [linkedTarget, setLinkedTarget] = useState<(Omit<InsertLinkedDatabaseInput, 'collectionId' | 'sourceViewId'> & { anchorId: string })>()
  const [mentionInfo, setMentionInfo] = useState<MentionTriggerInfo | null>(null)
  const [pageLocationRequest, setPageLocationRequest] = useState<{
    input: CreateReferencedSubpageInput
    title: string
    opener: Element | null
  }>()
  const pageBody = subtree.root.content.filter(id => !isInlineSubpage(subtree.blocks[id]))
  const [plusSlashTarget, setPlusSlashTarget] = useState<{
    anchorId: string
    above?: boolean
    rect: DOMRect
  } | null>(null)
  const [actionMenu, setActionMenu] = useState<{ block: BlockRecord; rect: DOMRect } | null>(null)
  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(new Set())
  const [dragging, setDragging] = useState<BlockDragSelection | null>(null)
  const releasePageDrag = useRef<(() => void) | undefined>(undefined)
  const clearPageDrag = useCallback(() => {
    releasePageDrag.current?.()
    releasePageDrag.current = undefined
  }, [])
  useEffect(() => clearPageDrag, [subtree.root.id, clearPageDrag])
  const selectionAnchor = useRef<string | null>(null)
  const selectionHead = useRef<string | null>(null)
  type SelectionCommands = {
    pending?: Promise<string[]>
    target?: string[]
    generations: string[][]
    index: number
    waitingForCopies?: boolean
    reveal?: string
    reverse?: boolean
  }
  const selectionCommands = useRef<SelectionCommands>({ generations: [], index: 0 })
  const blockEntryCaret = useRef<{ id: string; anchor: number; head: number } | null>(null)
  const rangeComposing = useRef(false)
  const rangeInput = useRef<HTMLTextAreaElement>(null)
  const characterParts = useRef<RangePart[]>([])
  const [formatParts, setFormatParts] = useState<RangePart[] | null>(null)
  const [rangeBubble, setRangeBubble] = useState<(SelectionBubbleInfo & { mixed: MixedMarks }) | null>(null)
  const [rangeBubbleHidden, setRangeBubbleHidden] = useState(false)
  const formatTail = useRef<Promise<void> | null>(null)
  const lastFormatted = useRef<RangePart[] | null>(null)
  const pendingWrites = useRef(new Map<string, Promise<BlockRecord>>())
  const committingRange = useRef<Promise<void> | null>(null)
  const rangeStart = useRef<{ id: string; from: number } | null>(null)
  const [linkEditor, setLinkEditor] = useState<{ parts: RangePart[]; rect: DOMRect; href: string } | null>(null)
  const { paint, clear } = useCharacterHighlight()
  const directedRange = useRef<DirectedRange | null>(null)
  const verticalGoal = useRef<number | null>(null)
  const clearRange = useCallback(() => {
    characterParts.current = []
    lastFormatted.current = null
    setFormatParts(null)
    setRangeBubble(null)
    directedRange.current = null
    verticalGoal.current = null
    clear()
  }, [clear])
  useEffect(() => {
    const outside = (event: FocusEvent | MouseEvent): void => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        // The page finder temporarily owns keyboard focus. Esc returns it to the
        // same cross-paragraph selection, including its anchor and direction.
        if (characterParts.current.length && event.target instanceof Element && event.target.closest('[data-page-find]')) {
          setRangeBubbleHidden(true)
          return
        }
        clearRange()
        setLinkEditor(null)
      }
    }
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('focusin', outside)
    return () => {
      clearRange()
      document.removeEventListener('mousedown', outside, true)
      document.removeEventListener('focusin', outside)
    }
  }, [clearRange, subtree.root.id])
  const locked = useRef(readOnly)
  locked.current = readOnly
  const plainPasteTarget = useRef<EventTarget | null>(null)
  const consumePlainPaste = useCallback((target: EventTarget | null) => {
    const plain = plainPasteTarget.current !== null && target === plainPasteTarget.current
    plainPasteTarget.current = null
    return plain
  }, [])

  const flushRange = useCallback((ids: string[]) => {
    for (const id of ids) handlesRef.current.get(id)?.flushPendingChange()
    return Promise.all(ids.map(id => pendingWrites.current.get(id)))
  }, [])

  function formatSelection(parts: RangePart[], mark: TextFormatMark, mode: TextFormatMode) {
    if (locked.current || rangeComposing.current || characterParts.current !== parts ||
        (committingRange.current && committingRange.current !== formatTail.current)) return
    const selected = parts.filter(part => part.handle && part.from < part.to)
    if (!selected.length) return
    const previous = formatTail.current
    const write = async () => {
      if (previous) await previous
      await flushRange(selected.map(part => part.id))
      if (locked.current || rangeComposing.current || characterParts.current !== parts) return
      const ranges = selected.map(part => {
        const handle = handlesRef.current.get(part.id)
        if (!handle || part.to > handle.size() || richTextToPlainText(handle.slice(part.from, part.to)) !== part.text) {
          throw new Error('The selected text has changed. Select it again.')
        }
        return { blockId: part.id, from: part.from, to: part.to }
      })
      await actions.formatTextRanges(ranges, mark, mode)
      if (characterParts.current === parts) lastFormatted.current = parts
    }
    const pending = write()
    formatTail.current = committingRange.current = pending
    void pending.catch(error => actions.onNotify?.(String(error))).finally(() => {
      if (formatTail.current === pending) formatTail.current = null
      if (committingRange.current === pending) committingRange.current = null
    })
  }

  function colorTextRange(parts: RangePart[], color: EditorColor) {
    formatSelection(parts, ['h', color], color === 'default' ? 'unset' : 'set')
  }

  function colorBlock(id: string, color: EditorColor) {
    const value = color === 'default' ? undefined : color
    if (subtree.blocks[id]?.format.block_color === value) return
    void flushRange([id]).then(() => {
      if (!locked.current) return actions.updateBlockFormat(id, { block_color: value })
    }).catch(error => actions.onNotify?.(String(error)))
  }

  function applyRecentColor(event: React.KeyboardEvent<HTMLDivElement>, target: HTMLElement, rowId?: string) {
    const color = actions.lastColor
    if (!color || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.key.toLowerCase() !== 'h') return false
    const handle = rowId && target.matches('.ln-pm-editor') ? handlesRef.current.get(rowId) : undefined
    const range = target === rangeInput.current
    const blocks = target === event.currentTarget && selectedBlockIds.size > 0
    if (!range && !blocks && !(rowId && (handle || target.matches('[data-code-editor]')))) return false
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat || handle?.isComposing()) return true
    if (range) colorTextRange(characterParts.current, color)
    else if (blocks) editBlockSelection({ type: 'color', color: color === 'default' ? undefined : color })
    else if (rowId) {
      const selection = handle?.selection()
      if (handle && selection && selection.anchor !== selection.head) handle.setColor(color)
      else colorBlock(rowId, color)
    }
    return true
  }

  const pasteParagraphs = useCallback(async (ids: string[], from: number, to: number, inserted: string | ClipboardParagraph[]) => {
    if (locked.current) return
    const endHandle = handlesRef.current.get(ids[ids.length - 1])
    if (!endHandle) throw new Error('The selected paragraph is no longer available.')
    const owner = document.activeElement
    const suffixLength = endHandle.size() - to
    await flushRange(ids)
    if (locked.current) throw new Error('The page is locked.')
    const tail = await actions.replaceTextRange(ids, from, to, inserted)
    const offset = richTextToPlainText(tail.properties.title).length - suffixLength
    setPendingFocus({ blockId: tail.id, position: offset, version: tail.version, owner })
  }, [actions, flushRange])

  const runRangeEdit = useCallback((edit: () => Promise<void>) => {
    if (committingRange.current && committingRange.current !== formatTail.current) return
    const pending = formatTail.current ? formatTail.current.then(edit) : edit()
    committingRange.current = pending
    void pending.catch(error => actions.onNotify?.(String(error))).finally(() => {
      committingRange.current = null
    })
  }, [actions.onNotify])

  useEffect(() => {
    const input = rangeInput.current
    if (!input || readOnly || !actions.onUndo) return
    return bindRangeHistory(input, () => committingRange.current, redo => {
      if (lastFormatted.current === characterParts.current) {
        if (redo) actions.onRedo?.()
        else actions.onUndo?.()
        return
      }
      // A queued animation frame may otherwise focus the paste tail after Undo removes it.
      setPendingFocus(null)
      clearRange()
      input.value = ''
      const edge = rangeStart.current
      if (edge && containerRef.current?.contains(document.activeElement)) {
        const handle = handlesRef.current.get(edge.id)
        if (handle) {
          const offset = Math.min(edge.from, handle.size())
          handle.selectRange(offset, offset)
        }
      }
      if (redo) actions.onRedo?.()
      else actions.onUndo?.()
    })
  }, [actions, clearRange, readOnly])

  useEffect(() => {
    const root = containerRef.current
    if (!root || readOnly || !actions.onUndo) return
    // Electron dispatches its menu command directly on the focused DOM element.
    // A quick Undo must wait for an in-flight structural paste before choosing a transaction.
    const history = (event: Event) => {
      const pending = committingRange.current
      if (!pending || !(event.target instanceof Element) || !event.target.closest('.ln-pm-editor')) return
      let redo = event.type === 'topia:workspace-redo'
      if (event instanceof KeyboardEvent) {
        if (event.isComposing || event.keyCode === 229 || event.altKey || !(event.metaKey || event.ctrlKey) ||
            event.key.toLowerCase() !== 'z') return
        redo = event.shiftKey
      }
      event.preventDefault()
      event.stopPropagation()
      void pending.then(() => {
        setPendingFocus(null)
        if (redo) actions.onRedo?.()
        else actions.onUndo?.()
      }, () => {})
    }
    const types = ['keydown', 'topia:workspace-undo', 'topia:workspace-redo']
    for (const type of types) root.addEventListener(type, history, true)
    return () => { for (const type of types) root.removeEventListener(type, history, true) }
  }, [actions, readOnly])

  const replaceCharacters = (): void => {
    const parts = characterParts.current
    const input = rangeInput.current
    if (readOnly || !input || !parts.length || (committingRange.current && committingRange.current !== formatTail.current)) return
    const first = parts[0], last = parts[parts.length - 1]
    const from = first.handle?.pageMentionDeletionRange(first.from, first.to)?.from ?? first.from
    const to = last.handle?.pageMentionDeletionRange(last.from, last.to)?.to ?? last.to
    runRangeEdit(async () => {
      await flushRange(parts.map(part => part.id))
      if (locked.current) throw new Error('The page is locked.')
      const inserted = input.value
      const prefix = first.handle?.slice(0, from) ?? []
      const suffix = last.handle?.slice(to) ?? []
      const result = await actions.replaceTextRange(parts.map(part => part.id), from, to, inserted)
      if (parts !== characterParts.current || !input.isConnected) return
      const finalText = input.value
      clearRange()
      let title = result.properties.title ?? []
      if (finalText !== inserted) {
        title = concatRichText(concatRichText(prefix, plainTextToRichText(finalText)), suffix)
        await actions.updateBlockProperties(first.id, { title })
      }
      input.value = ''
      handlesRef.current.get(first.id)?.showReplacement(title, from + finalText.length)
    })
  }

  const [selectingWithMouse, setSelectingWithMouse] = useState(false)
  const selectionDrag = useRef<AbortController | null>(null)
  useEffect(() => () => selectionDrag.current?.abort(), [subtree.root.id])
  const marqueeDragged = useRef(false)
  const creatingTail = useRef(false)
  const marqueeBoxRef = useRef<HTMLDivElement>(null)
  const setMarqueeBox = (rect: { left: number; top: number; width: number; height: number } | null) => {
    const box = marqueeBoxRef.current
    if (!box) return
    if (!rect) {
      box.style.display = 'none'
      return
    }
    box.style.display = 'block'
    box.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`
    box.style.width = `${rect.width}px`
    box.style.height = `${rect.height}px`
  }

  const visibleEditableIds = useMemo(
    () => flattenVisibleEditableIds(subtree.root.id, subtree.blocks),
    [subtree]
  )
  useEffect(() => {
    clearBlockSelection()
    setActionMenu(null)
    setSlashInfo(null)
    setDateTarget(null)
    setPageLinkPicker(undefined)
    setBookmarkPicker(undefined)
    setPlusSlashTarget(null)
    setMentionInfo(null)
    setPageLocationRequest(undefined)
    setBubbleInfo(null)
    setLinkEditor(null)
  }, [subtree.root.id])
  const allHeadings = useMemo(
    () => collectHeadings(subtree.root.id, subtree.blocks),
    [subtree]
  )

  const navigateOutline = useCallback((id: string) => {
    const collapsedAncestors: string[] = []
    const visited = new Set<string>()
    let node = subtree.blocks[id]
    while (node?.parent_table === 'block' && node.parent_id !== subtree.root.id && !visited.has(node.id)) {
      visited.add(node.id)
      node = subtree.blocks[node.parent_id]
      if (node?.format.toggle_collapsed && isToggleBlock(node.type)) collapsedAncestors.push(node.id)
    }
    if (collapsedAncestors.length) setReadingToggles(previous => {
      const expanded = new Map(previous)
      for (const ancestor of collapsedAncestors) expanded.set(ancestor, false)
      return expanded
    })
    setOutlineTarget(id)
  }, [subtree])

  useLayoutEffect(() => {
    const root = containerRef.current
    if (!root || !outlineTarget) return
    setOutlineTarget(undefined)
    const target = findOutlineHeading(root, outlineTarget)
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center', inline: 'nearest', container: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    } as ScrollIntoViewOptions)
  }, [outlineTarget])

  useImperativeHandle(ref, () => ({
    snapshotSelection,
    restoreSelection,
    async focusFirstOrCreateBlock() {
      if (readOnly) return
      const firstId = visibleEditableIds[0]
      if (firstId) {
        handlesRef.current.get(firstId)?.focusAtStart()
        return
      }
      const created = await actions.createBlock({
        parentId: subtree.root.id,
        type: 'text',
        title: ''
      })
      setPendingFocus({ blockId: created.id, position: 'start' })
    }
  }))

  const restoreWritingFocus = useCallback((focus: WritingFocus) => {
    // Commands such as a split or paste may already have chosen a destination.
    setPendingFocus(requested => requested ?? focus)
  }, [])

  // Fulfill deferred focus right after a newly split/created/merged block mounts
  useEffect(() => {
    if (!pendingFocus) return
    if (pendingFocus.targetType && subtree.blocks[pendingFocus.blockId]?.type !== pendingFocus.targetType) return
    // The desktop mutation can resolve before its refreshed subtree arrives.
    if (pendingFocus.version !== undefined && (subtree.blocks[pendingFocus.blockId]?.version ?? -1) < pendingFocus.version) return
    if (subtree.blocks[pendingFocus.blockId]?.type === 'table') {
      const first = containerRef.current?.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(pendingFocus.blockId)}"] ${SIMPLE_TABLE_TEXT}`
      )
      if (first) { first.focus(); setPendingFocus(null) }
      return
    }
    const type = subtree.blocks[pendingFocus.blockId]?.type
    if (type === 'collection_view') {
      const row = containerRef.current?.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(pendingFocus.blockId)}"] > [tabindex="-1"]`
      )
      if (row && (document.activeElement === pendingFocus.owner || document.activeElement === document.body)) {
        row.focus({ preventScroll: true })
        row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
      setPendingFocus(null)
      return
    }
    const focusTargets = { code: '[data-code-editor]', page: '[data-child-page-link]', link_to_page: '[data-page-link-block]',
      bookmark: '[data-bookmark-open]' }
    const selector = type && focusTargets[type as keyof typeof focusTargets]
    if (selector) {
      const field = containerRef.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(pendingFocus.blockId)}"] ${selector}`)
      if (field && (document.activeElement === document.body || field === document.activeElement)) {
        field.focus({ preventScroll: true })
        if (field instanceof HTMLTextAreaElement) {
          const position = pendingFocus.position
          if (typeof position === 'object') {
            const { anchor, head } = position
            field.setSelectionRange(Math.min(anchor, head), Math.max(anchor, head), anchor > head ? 'backward' : 'forward')
          } else {
            const offset = position === 'end' ? field.value.length : position === 'start' ? 0 : position
            field.setSelectionRange(offset, offset)
          }
        }
      }
      setPendingFocus(null)
      return
    }
    if (!handlesRef.current.has(pendingFocus.blockId)) return
    // StrictMode can destroy and recreate the new EditorView in the same effect flush.
    const frame = requestAnimationFrame(() => {
      if (pendingFocus.owner && document.activeElement !== pendingFocus.owner && document.activeElement !== document.body) {
        setPendingFocus(null)
        return
      }
      const handle = handlesRef.current.get(pendingFocus.blockId)
      if (!handle) return
      if (typeof pendingFocus.position === 'object') {
        // Focus may have moved to another control while React mounted the row.
        if (document.activeElement === document.body) {
          const size = handle.size()
          handle.selectRange(Math.min(size, pendingFocus.position.anchor), Math.min(size, pendingFocus.position.head))
        }
      } else if (typeof pendingFocus.position === 'number') {
        const caret = Math.min(pendingFocus.position, handle.size())
        handle.selectRange(caret, caret)
      } else if (pendingFocus.position === 'end') handle.focusAtEnd()
      else handle.focusAtStart()
      setPendingFocus(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [subtree, pendingFocus])

  useEffect(() => {
    const editLink = (event: Event): void => {
      const root = containerRef.current
      if (readOnly || !root || !root.contains(document.activeElement)) return
      const cross = document.activeElement === rangeInput.current
      if (cross && (!rangeBubble || rangeComposing.current)) return
      let parts = cross ? characterParts.current : []
      if (!parts.length) {
        const row = document.activeElement?.closest<HTMLElement>('.ln-pm-editor')?.closest<HTMLElement>('[data-block-id]')
        const id = row?.dataset.blockId
        const handle = id && handlesRef.current.get(id)
        if (!id || !handle) return
        const bounds = handle.nativeSelectionBounds()
        if (!bounds || bounds.from === bounds.to) return
        const { from, to } = bounds
        parts = [{ id, handle, from, to, text: '', range: handle.domRange(from, to) }]
      }
      const rect = parts.find(part => part.range)?.range?.getBoundingClientRect()
      if (!rect) return
      event.preventDefault()
      // A second link command can arrive before React repaints the toolbar.
      // Read the current selection so reopening it edits the committed URL.
      const titles = parts.flatMap(part => {
        const handle = handlesRef.current.get(part.id)
        return handle && part.from < part.to ? [handle.slice(part.from, part.to)] : []
      })
      setLinkEditor({ parts, rect, href: rangeMarkState(titles)?.active.link ?? '' })
    }
    window.addEventListener('topia:edit-selection-link', editLink)
    return () => window.removeEventListener('topia:edit-selection-link', editLink)
  }, [readOnly, bubbleInfo, rangeBubble])

  function selectableRows(root: HTMLElement) {
    return editorRows(root).filter(row => row.querySelector(':scope > [tabindex="-1"]'))
  }

  const selectRows = (root: HTMLElement, anchor: string, head: string, reveal = false, rows = selectableRows(root)): void => {
    const a = rows.findIndex(row => row.dataset.blockId === anchor)
    const b = rows.findIndex(row => row.dataset.blockId === head)
    if (a < 0 || b < 0) return
    selectionCommands.current = { generations: [], index: 0 }
    const active = root.ownerDocument.activeElement
    if (active !== root) {
      const id = active?.closest<HTMLElement>('[data-block-id]')?.dataset.blockId
      let caret = id && active?.matches('.ln-pm-editor') ? handlesRef.current.get(id)?.selection() : undefined
      if (active instanceof HTMLTextAreaElement && active.matches('[data-code-editor]')) {
        const backward = active.selectionDirection === 'backward'
        caret = { anchor: backward ? active.selectionEnd : active.selectionStart, head: backward ? active.selectionStart : active.selectionEnd }
      }
      blockEntryCaret.current = id && caret ? { id, ...caret } : null
    }
    selectionAnchor.current = anchor
    selectionHead.current = head
    setSelectedBlockIds(new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map(row => row.dataset.blockId!)))
    root.focus({ preventScroll: true })
    root.ownerDocument.getSelection()?.removeAllRanges()
    if (reveal) rows[b].querySelector(':scope > [tabindex="-1"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function selectAllInEditor(event: React.KeyboardEvent<HTMLDivElement>, target: HTMLElement, rowId?: string): boolean {
    const root = event.currentTarget
    const primary = isMacPlatform() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    if (event.key.toLowerCase() !== 'a' || !primary || event.altKey || event.shiftKey ||
        event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return false
    const paragraph = rowId && target.matches('.ln-pm-editor') ? handlesRef.current.get(rowId) : undefined
    const crossRange = target === rangeInput.current && characterParts.current.length > 0
    if (!paragraph && target !== root && !crossRange) return false
    if (paragraph?.isComposing() || rangeComposing.current) return false
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return true

    const size = paragraph?.size() ?? 0
    const range = paragraph?.nativeSelectionBounds()
    if (paragraph && size && (range?.from !== 0 || range.to !== size)) {
      paragraph.selectRange(0, size)
      return true
    }
    // The mirror is a block on this page. Its rendered contents belong to the source page.
    const rows = selectableRows(root).filter(row => !row.parentElement?.closest('[data-synced-mirror]'))
    if (rows.length) {
      if (crossRange) clearRange()
      selectRows(root, rows[0].dataset.blockId!, rows[rows.length - 1].dataset.blockId!, false, rows)
    }
    return true
  }

  const activateBlock = useCallback((id: string) => {
    const block = subtree.blocks[id]
    if (!block?.alive) return false
    if (isToggleBlock(block.type)) {
      const collapsed = !block.format.toggle_collapsed
      if (readOnly) setReadingToggles(previous => new Map(previous).set(id, collapsed))
      else if (revealedToggleIds.includes(id)) setReadingToggles(previous => {
        const next = new Map(previous)
        next.delete(id)
        return next
      })
      else startTransition(async () => {
        showToggle({ id, collapsed })
        try {
          await actions.updateBlockFormat(id, { toggle_collapsed: collapsed })
        } catch (error) {
          actions.onNotify?.(String(error))
        }
      })
    } else if (!readOnly && actions.convertLiteralToggle && literalTogglePrefix(block)) {
      void flushRange([id])
        .then(() => { if (!locked.current) return actions.convertLiteralToggle?.(id) })
        .catch(error => actions.onNotify?.(String(error)))
    } else if (block.type === 'to_do' && !readOnly) {
      const checked = richTextToPlainText(block.properties.checked) === 'Yes'
      void actions.updateBlockProperties(id, { checked: [[checked ? 'No' : 'Yes']] }).catch(error => actions.onNotify?.(String(error)))
    } else if (block.type === 'page' || block.type === 'collection_view_page') {
      actions.onNavigatePage(id)
    } else return false
    return true
  }, [actions, flushRange, subtree.blocks, readOnly, revealedToggleIds, showToggle])

  function moveSelection(ids: string[]) {
    const pagesOnly = ids.every(id => ['page', 'collection_view_page'].includes(subtree.blocks[id]?.type))
    return { pageId: subtree.root.id, ids, pagesOnly, revealedToggleIds }
  }

  // Block keyboard shortcuts — scoped strictly to the active editor container
  useEffect(() => {
    if (readOnly) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      const root = containerRef.current
      if (!root || !root.contains(document.activeElement) || e.defaultPrevented || linkEditor || actionMenu || slashInfo || mentionInfo || plusSlashTarget || linkedTarget || dateTarget || pageLinkPicker) return
      const mod = e.metaKey || e.ctrlKey
      if (document.activeElement?.closest('[data-block-editor]') !== root ||
          document.activeElement.closest('[data-database-view], [data-simple-table], [data-editor-menu]')) return
      const activeRow = document.activeElement.closest<HTMLElement>('[data-block-id]')
      const focusedId = activeRow?.dataset.blockId ?? (document.activeElement === root ? selectionHead.current : null)
      if (e.key === 'Escape' && activeRow && focusedId) {
        e.preventDefault()
        selectRows(root, focusedId, focusedId)
        return
      }
      if (!mod || !focusedId) return
      const focusedBlock = subtree.blocks[focusedId]
      if (!focusedBlock || !focusedBlock.alive) return

      if (e.key === 'Enter' && !e.shiftKey && !e.altKey && document.activeElement === root && selectedBlockIds.size === 1) {
        if (!e.repeat && activateBlock(focusedId)) e.preventDefault()
        return
      }

      // Cmd+/ -> open 6-dot Block Action Menu on focused block
      if (e.key === '/') {
        e.preventDefault()
        const el = root.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(focusedId)}"]`)
        const rect = el?.getBoundingClientRect() ?? new DOMRect(300, 200, 100, 24)
        setActionMenu({ block: focusedBlock, rect })
        return
      }

      // Cmd+D -> Duplicate focused block
      if (e.key.toLowerCase() === 'd' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        void actions.duplicateBlock(focusedId)
        return
      }

      // Cmd+Shift+P -> Move to...
      if (e.key.toLowerCase() === 'p' && e.shiftKey && actions.onRequestMoveTo) {
        e.preventDefault()
        const group = document.activeElement === root && selectedBlockIds.size > 1
        const ids = group ? [...selectedBlockIds] : [focusedId]
        actions.onRequestMoveTo(focusedId, moveSelection(ids))
        return
      }

      // Cmd+Shift+ArrowUp / ArrowDown -> move block up/down among siblings
      if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const parent = subtree.blocks[focusedBlock.parent_id]
        if (!parent) return
        const idx = parent.content.indexOf(focusedId)
        if (idx < 0) return
        if (e.key === 'ArrowUp' && idx > 0) {
          e.preventDefault()
          void actions.moveBlock({
            blockId: focusedId,
            targetParentId: parent.id,
            targetParentTable: 'block',
            beforeId: parent.content[idx - 1]
          })
        } else if (e.key === 'ArrowDown' && idx < parent.content.length - 1) {
          e.preventDefault()
          void actions.moveBlock({
            blockId: focusedId,
            targetParentId: parent.id,
            targetParentTable: 'block',
            afterId: parent.content[idx + 1]
          })
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [actions, activateBlock, readOnly, subtree.blocks, selectedBlockIds, actionMenu, linkEditor, slashInfo, mentionInfo, plusSlashTarget, linkedTarget, dateTarget, pageLinkPicker, revealedToggleIds])

  function clearBlockSelection() {
    selectionCommands.current = { generations: [], index: 0 }
    selectionAnchor.current = null
    selectionHead.current = null
    blockEntryCaret.current = null
    setSelectedBlockIds(new Set())
  }

  function trashSelectedBlocks() {
    const ids = [...selectedBlockIds].filter(id => {
      let parent = subtree.blocks[id]
      const seen = new Set([id])
      while (parent?.parent_table === 'block' && parent.parent_id !== subtree.root.id) {
        if (selectedBlockIds.has(parent.parent_id) || seen.has(parent.parent_id)) return false
        seen.add(parent.parent_id)
        parent = subtree.blocks[parent.parent_id]
      }
      return true
    })
    // Removing the root of a selected subtree keeps its children attached for restore.
    if (!ids.length || readOnly) return
    const write = actions.batchTrashBlocks ? actions.batchTrashBlocks(ids) : Promise.all(ids.map(id => actions.trashBlock(id)))
    clearBlockSelection()
    void write.catch(error => actions.onNotify?.(String(error)))
  }

  function applyBlockSelection(ids: string[], reverse = false) {
    selectionAnchor.current = ids[reverse ? ids.length - 1 : 0] ?? null
    selectionHead.current = ids[reverse ? 0 : ids.length - 1] ?? null
    blockEntryCaret.current = null
    setSelectedBlockIds(new Set(ids))
  }

  // Queue fast consecutive commands against the result of the previous one.
  // A new pointer/keyboard selection owns its own queue and focus.
  function editBlockSelection(command: BlockSelectionCommand, ids = [...selectedBlockIds]) {
    const root = containerRef.current
    if (!root || readOnly || !ids.length) return
    root.focus({ preventScroll: true })
    const session = selectionCommands.current
    const reverse = ids.length > 1 && selectionHead.current === ids[0]
    const pending = (session.pending ?? Promise.resolve(session.target ?? ids)).then(async source => {
      await flushRange(source)
      const result = await actions.editSelectedBlocks(subtree.root.id, source, command, revealedToggleIds)
      if (selectionCommands.current !== session || root !== document.activeElement) return result
      session.target = result
      if (command === 'duplicate') {
        const current = session.generations[session.index]
        if (!current || current.length !== source.length || current.some((id, i) => source[i] !== id)) {
          session.generations = [source]
          session.index = 0
        }
        session.generations.splice(++session.index, Infinity, result)
        session.waitingForCopies = true
      }
      if (session.pending === pending) {
        session.reverse = reverse
        session.reveal = result[reverse ? 0 : result.length - 1]
        applyBlockSelection(result, reverse)
      }
      return result
    })
    session.pending = pending
    void pending.catch(error => actions.onNotify?.(String(error))).finally(() => {
      if (session.pending === pending) session.pending = undefined
    })
  }

  useEffect(() => {
    const root = containerRef.current
    if (!root || root !== document.activeElement) return
    const session = selectionCommands.current
    if (session.generations.length) {
      const exists = (ids: string[]) => ids.every(id => subtree.blocks[id]?.alive)
      if (session.waitingForCopies && !exists(session.generations[session.index])) return
      session.waitingForCopies = false
      // Undo/redo may restore several generations between renderer refreshes.
      const index = session.generations.findLastIndex(exists)
      if (index >= 0 && index !== session.index) {
        session.index = index
        const ids = session.generations[index]
        session.target = ids
        applyBlockSelection(ids, session.reverse)
        session.reveal = ids[session.reverse ? 0 : ids.length - 1]
      }
    }
    if (session.reveal) {
      const body = root.querySelector(`[data-block-id="${CSS.escape(session.reveal)}"] > [tabindex="-1"]`)
      if (body) {
        body.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        session.reveal = undefined
      }
    }
  }, [subtree, selectedBlockIds])

  function handleSelectedKey(event: React.KeyboardEvent<HTMLDivElement>): boolean {
    const root = event.currentTarget
    if (event.target !== root || !selectedBlockIds.size || event.defaultPrevented || event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode === 229 || event.altKey) return false
    const mod = event.metaKey || event.ctrlKey
    let command: BlockSelectionCommand | undefined
    if (!mod && event.key === 'Tab') command = event.shiftKey ? 'outdent' : 'indent'
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'd') command = 'duplicate'
    if (mod && event.shiftKey && event.key === 'ArrowUp') command = 'moveUp'
    if (mod && event.shiftKey && event.key === 'ArrowDown') command = 'moveDown'
    if (command && !readOnly) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat || command === 'moveUp' || command === 'moveDown') editBlockSelection(command)
      return true
    }
    if (mod) return false
    const head = selectionHead.current
    if (event.key === 'Escape') {
      clearBlockSelection()
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && head) {
      const rows = selectableRows(root)
      const index = rows.findIndex(row => row.dataset.blockId === head)
      const next = index < 0 ? undefined : rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.dataset.blockId
      if (next) {
        blockEntryCaret.current = null
        selectRows(root, event.shiftKey && selectionAnchor.current ? selectionAnchor.current : next, next, true)
      }
    } else if (event.key === 'Enter' && !event.shiftKey && head) {
      const block = subtree.blocks[head]
      const editor = handlesRef.current.get(head)
      const body = root.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(head)}"] > [tabindex="-1"]`)
      if (block?.type === 'page' || block?.type === 'collection_view_page') actions.onNavigatePage(head)
      else if (block?.type === 'link_to_page') {
        const target = pageLinkTarget(block.properties.title)
        if (target) {
          if (actions.onOpenWorkspaceLink) actions.onOpenWorkspaceLink(workspaceLink({ pageId: target }))
          else actions.onNavigatePage(target)
        }
      }
      else if (block?.type === 'bookmark') body?.querySelector<HTMLButtonElement>('[data-bookmark-open]')?.click()
      else if (editor) {
        const caret = blockEntryCaret.current
        if (caret?.id === head) editor.selectRange(Math.min(caret.anchor, editor.size()), Math.min(caret.head, editor.size()))
        else editor.focusAtEnd()
      } else if (block?.type === 'equation') body?.querySelector('button')?.click()
      else {
        const field = body?.querySelector<HTMLElement>(`[data-code-editor], ${SIMPLE_TABLE_TEXT}, [role="gridcell"]`)
        if (!field) return false
        field.focus()
        if (field instanceof HTMLTextAreaElement) {
          const caret = blockEntryCaret.current
          if (caret?.id === head) field.setSelectionRange(Math.min(caret.anchor, caret.head), Math.max(caret.anchor, caret.head),
            caret.anchor > caret.head ? 'backward' : 'forward')
          else field.setSelectionRange(field.value.length, field.value.length)
        }
      }
      clearBlockSelection()
    } else if (!readOnly && (event.key === 'Backspace' || event.key === 'Delete')) {
      trashSelectedBlocks()
    } else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  function copySelectedBlocks(event: React.ClipboardEvent<HTMLDivElement>, cut: boolean) {
    if (event.target !== event.currentTarget || !selectedBlockIds.size) return
    event.preventDefault()
    event.stopPropagation()
    // Clipboard events are synchronous. Capture drafts and the corresponding tree
    // once, then verify that same content in SQLite before removing anything.
    const snapshot = new Map<string, BlockRecord>()
    const writes: Promise<unknown>[] = []
    const liveRow = (id: string) => {
      const previous = snapshot.get(id)
      if (previous) return previous
      const row = subtree.blocks[id]
      const patch: BlockProperties = Object.create(null)
      const element = containerRef.current?.querySelector(`[data-table-row="${CSS.escape(id)}"]`)
      for (const editor of element?.querySelectorAll(SIMPLE_TABLE_TEXT) ?? []) {
        const column = editor.closest<HTMLElement>('[data-table-column]')?.dataset.tableColumn
        if (!column) continue
        const draft = snapshotTableText(editor, simpleTableCell(row, column))
        if (draft?.value) patch[column] = draft.value
        if (draft?.writes.length) writes.push(...draft.writes)
      }
      const record = Object.keys(patch).length ? { ...row, properties: { ...row.properties, ...patch } } : row
      snapshot.set(id, record)
      return record
    }
    const liveTitle = (id: string) => {
      const previous = snapshot.get(id)
      if (previous) return previous.properties.title
      const block = subtree.blocks[id]
      const handle = handlesRef.current.get(id)
      handle?.flushPendingChange()
      const draft = handle?.getCurrentRichText()
      const write = pendingWrites.current.get(id)
      if (write) writes.push(write)
      const hasDraft = draft !== undefined && (draft.length > 0 || block.properties.title !== undefined || write !== undefined)
      const record = hasDraft ? { ...block, properties: { ...block.properties, title: draft } } : block
      snapshot.set(id, record)
      return record.properties.title
    }
    try {
      if (cut && readOnly) return
      if (cut && !canCutSelectedBlocksLosslessly(selectedBlockIds, subtree, liveTitle, liveRow)) {
        actions.onNotify?.('此选区含有粘贴时无法还原的内容，请使用复制或移动。')
        return
      }
      if (!writeSelectedBlockClipboard(event.clipboardData, selectedBlockIds, subtree, liveTitle, liveRow) || !cut) return
      const records = [...snapshot.values()]
      const roots = records.filter(block => !snapshot.has(block.parent_id)).map(block => block.id)
      void Promise.all(writes).then(() => actions.trashCopiedBlocks(roots, records)).then(() => {
        setSelectedBlockIds(current => current === selectedBlockIds ? new Set() : current)
      }).catch(error => actions.onNotify?.(String(error)))
    } catch (error) {
      actions.onNotify?.(String(error))
    }
  }

  useEffect(() => {
    if (!selectedBlockIds.size) return
    const root = containerRef.current
    const clearOutside = (event: Event): void => {
      if (event.target instanceof Node && !root?.contains(event.target)) clearBlockSelection()
    }
    window.addEventListener('mousedown', clearOutside, true)
    window.addEventListener('focusin', clearOutside)
    return () => {
      window.removeEventListener('mousedown', clearOutside, true)
      window.removeEventListener('focusin', clearOutside)
    }
  }, [selectedBlockIds])

  const registerHandle = useCallback((blockId: string, handle: RichTextEditorHandle | null) => {
    if (handle) handlesRef.current.set(blockId, handle)
    else handlesRef.current.delete(blockId)
  }, [])

  async function insertFromBlockPicker(picker: BlockPickerTarget, type: 'link_to_page' | 'bookmark', title: RichText): Promise<void> {
    const anchor = subtree.blocks[picker.anchorId]
    const owner = document.activeElement
    if (!anchor || locked.current || containerRef.current?.dataset.editorPageId !== subtree.root.id) return
    if (picker.range) {
      const { fromPos, toPos, query } = picker.range
      const handle = handlesRef.current.get(anchor.id)
      if (!handle || richTextToPlainText(handle.slice(fromPos, toPos)) !== '/' + query) {
        throw new Error('命令所在的文字已变化，请重新输入命令。')
      }
      await pasteParagraphs([anchor.id], fromPos, toPos, [{ type, title }])
    } else {
      const created = await actions.createBlock({ parentId: anchor.parent_id, type,
        ...(picker.above ? { beforeId: anchor.id } : { afterId: anchor.id }), properties: { title } })
      setPendingFocus({ blockId: created.id, position: 'start', targetType: type, version: created.version, owner })
    }
  }

  const handleSelectSlashCommand = useCallback(
    async (item: SlashCommandItem) => {
      const viewType = inlineDatabaseViews[item.type as keyof typeof inlineDatabaseViews]
      const uploadKinds = { upload_image: 'image', upload_video: 'video', upload_pdf: 'pdf', upload_audio: 'audio' } as const
      const uploadKind = uploadKinds[item.type as keyof typeof uploadKinds]
      const upload = item.type === 'upload_asset' || uploadKind !== undefined

      async function insertTable(input: Parameters<BlockEditorActions['createSimpleTable']>[0]) {
        try {
          const table = await actions.createSimpleTable(input)
          setPendingFocus({ blockId: table.id, position: 'start', targetType: 'table', version: table.version })
        } catch (error) {
          actions.onNotify?.(String(error))
        }
      }

      // Triggered via "+" gutter button -> insert a new block below
      if (plusSlashTarget) {
        const anchorBlock = subtree.blocks[plusSlashTarget.anchorId]
        const parentId = anchorBlock?.parent_id ?? subtree.root.id
        const placement = plusSlashTarget.above ? { beforeId: anchorBlock?.id } : { afterId: anchorBlock?.id }
        setPlusSlashTarget(null)

        if (item.type === 'emoji') {
          setEmojiPicker({ anchorId: plusSlashTarget.anchorId, anchor: () => plusSlashTarget.rect, above: plusSlashTarget.above })
          return
        }
        if (item.type === 'link_to_page' || item.type === 'bookmark') {
          const open = item.type === 'link_to_page' ? setPageLinkPicker : setBookmarkPicker
          open({ anchorId: plusSlashTarget.anchorId, anchor: () => plusSlashTarget.rect, above: plusSlashTarget.above })
          return
        }
        if (item.type === 'table') {
          await insertTable({ parentId, ...placement })
          return
        }
        if (upload) {
          actions.onRequestUploadAsset(placement.afterId, placement.beforeId, uploadKind)
          return
        }
        if (item.type === 'linked_database') {
          setLinkedTarget({ parentId, anchorId: plusSlashTarget.anchorId, ...placement })
          return
        }
        if (viewType && actions.createDatabase) {
          await actions.createDatabase({
            parentId,
            parentTable: 'block',
            inline: true,
            initialViewType: viewType,
            ...placement
          })
          return
        }
        if (item.type === 'page') {
          const p = await actions.createPage({
            parentId,
            parentTable: 'block',
            title: '',
            icon: '📄',
            ...placement
          })
          actions.onNavigatePage(p.id)
          return
        }
        const created = await actions.createBlock({
          parentId,
          type: item.type as BlockType,
          ...placement,
          properties: item.type === 'to_do' ? { checked: [['No']] } : undefined,
          format:
            item.type === 'callout'
              ? { page_icon: '💡', block_color: 'gray_background' }
              : undefined
        })
        if (item.type === 'synced_block') {
          const inner = await actions.createBlock({ parentId: created.id, type: 'text' })
          setPendingFocus({ blockId: inner.id, position: 'start' })
        } else {
          setPendingFocus({ blockId: created.id, position: 'start' })
        }
        return
      }

      // Triggered inline by typing "/..." inside a block
      if (!slashInfo) return
      const targetBlock = subtree.blocks[slashInfo.blockId]
      const handle = handlesRef.current.get(slashInfo.blockId)
      if (item.type === 'emoji') {
        setSlashInfo(null)
        setEmojiPicker({ anchorId: slashInfo.blockId, anchor: slashInfo.anchor, range: slashInfo })
        return
      }
      if (item.type === 'link_to_page' || item.type === 'bookmark') {
        const open = item.type === 'link_to_page' ? setPageLinkPicker : setBookmarkPicker
        setSlashInfo(null)
        open({ anchorId: slashInfo.blockId, anchor: slashInfo.anchor, range: slashInfo })
        return
      }
      if (item.type === 'format_picker' && item.queryPrefix) {
        handle?.replaceCommandText(slashInfo.fromPos, slashInfo.toPos, '/' + item.queryPrefix + ' ')
        return
      }
      const change: SlashBlockFormatInput['change'] | undefined = item.type === 'format_color' && item.color
        ? { kind: 'color', value: item.color === 'default' ? undefined : item.color }
        : item.type === 'format_type' && item.turnType ? { kind: 'type', value: item.turnType } : undefined
      if (change && handle && targetBlock) {
        const owner = document.activeElement
        setSlashInfo(null)
        await flushRange([targetBlock.id])
        if (locked.current || containerRef.current?.dataset.editorPageId !== subtree.root.id) return
        const changed = await actions.applySlashBlockFormat({ blockId: targetBlock.id, from: slashInfo.fromPos, query: slashInfo.query, change })
        if (item.color) actions.onRememberColor?.(item.color)
        if (changed.type === 'page') actions.onNavigatePage(changed.id)
        else setPendingFocus({ blockId: changed.id, position: slashInfo.fromPos, targetType: changed.type, version: changed.version, owner })
        return
      }
      if (item.type === 'mention_date') {
        setSlashInfo(null)
        setDateTarget({ ...slashInfo, expected: '/' + slashInfo.query })
        return
      }
      if (handle) {
        handle.deleteRange(slashInfo.fromPos, slashInfo.toPos)
      }
      const remainingText = handle ? richTextToPlainText(handle.getCurrentRichText()).trim() : ''
      setSlashInfo(null)
      if (!targetBlock) return
      if (item.type === 'duplicate_block' || item.type === 'move_block' || item.type === 'delete_block') {
        await flushRange([targetBlock.id])
        if (locked.current) return
        if (item.type === 'duplicate_block') {
          const copy = await actions.duplicateBlock(targetBlock.id)
          setPendingFocus({ blockId: copy.id, position: 'end' })
        } else if (item.type === 'move_block') {
          actions.onRequestMoveTo?.(targetBlock.id, {
            pageId: subtree.root.id, ids: [targetBlock.id], pagesOnly: false, revealedToggleIds
          })
        } else await actions.trashBlock(targetBlock.id)
        return
      }
      if (item.type === 'table') {
        const replace = !remainingText && !targetBlock.content.length && targetBlock.type === 'text'
        await insertTable({ parentId: targetBlock.parent_id, ...(replace ? { replaceBlockId: targetBlock.id } : { afterId: targetBlock.id }) })
        return
      }

      if (upload) {
        actions.onRequestUploadAsset(targetBlock.id, undefined, uploadKind)
        return
      }
      if (item.type === 'linked_database') {
        const replace = handle && !handle.getCurrentRichText().length && !targetBlock.content.length && targetBlock.type === 'text'
        setLinkedTarget({ parentId: targetBlock.parent_id, anchorId: targetBlock.id,
          ...(replace ? { replaceBlockId: targetBlock.id } : { afterId: targetBlock.id }) })
        return
      }
      if (viewType && actions.createDatabase) {
        await actions.createDatabase({
          parentId: targetBlock.parent_id,
          parentTable: 'block',
          inline: true,
          initialViewType: viewType,
          afterId: targetBlock.id
        })
        if (!remainingText && targetBlock.type === 'text' && !targetBlock.content.length) await actions.trashBlock(targetBlock.id)
        return
      }
      if (item.type === 'page') {
        const p = await actions.createPage({
          parentId: targetBlock.parent_id,
          parentTable: 'block',
          title: '',
          icon: '📄',
          afterId: targetBlock.id
        })
        if (!remainingText) await actions.trashBlock(targetBlock.id)
        actions.onNavigatePage(p.id)
        return
      }
      if (item.type === 'synced_block') {
        const sb = await actions.createBlock({
          parentId: targetBlock.parent_id,
          type: 'synced_block',
          afterId: targetBlock.id
        })
        const inner = await actions.createBlock({ parentId: sb.id, type: 'text' })
        if (!remainingText) await actions.trashBlock(targetBlock.id)
        setPendingFocus({ blockId: inner.id, position: 'start' })
        return
      }

      await actions.turnBlockInto(targetBlock.id, item.type as BlockType)
      if (item.type === 'to_do') {
        await actions.updateBlockProperties(targetBlock.id, { checked: [['No']] })
      } else if (item.type === 'callout') {
        await actions.updateBlockFormat(targetBlock.id, {
          page_icon: '💡',
          block_color: 'gray_background'
        })
      }
      setPendingFocus({ blockId: targetBlock.id, position: 'end' })
    },
    [actions, flushRange, plusSlashTarget, revealedToggleIds, slashInfo, subtree.blocks, subtree.root.id]
  )

  const focusCharacterRange = useCallback((parts: RangePart[], backward: boolean) => {
    const input = rangeInput.current
    if (!input || !parts.length) return
    if (document.activeElement !== input) {
      window.getSelection()?.removeAllRanges()
      input.focus({ preventScroll: true })
    }
    rangeStart.current = { id: parts[0].id, from: parts[0].from }
    input.value = parts.map(part => part.text).join('\n')
    input.setSelectionRange(0, input.value.length, backward ? 'backward' : 'forward')
    setRangeBubbleHidden(false)
    setFormatParts(parts)
  }, [])

  function snapshotSelection(active: Element): BlockSelectionSnapshot | undefined {
    const root = containerRef.current
    if (!root || active.closest('[data-block-editor]') !== root) return
    if (active === rangeInput.current && directedRange.current && !rangeComposing.current) {
      const { anchor, head } = directedRange.current
      return { kind: 'range', anchor: { id: anchor.row.dataset.blockId!, offset: anchor.offset },
        head: { id: head.row.dataset.blockId!, offset: head.offset },
        parts: characterParts.current.map(({ id, from, to, text }) => ({ id, from, to, text })) }
    }
    if (active === root && selectedBlockIds.size && selectionAnchor.current && selectionHead.current) {
      return { kind: 'blocks', ids: [...selectedBlockIds], anchor: selectionAnchor.current, head: selectionHead.current }
    }
    if (active.matches(SIMPLE_TABLE_TEXT)) {
      const rowId = active.closest<HTMLElement>('[data-table-row]')?.dataset.tableRow
      const columnId = active.closest<HTMLElement>('[data-table-column]')?.dataset.tableColumn
      const selection = snapshotTableSelection(active)
      if (rowId && columnId && selection) {
        active.dispatchEvent(new Event('topia:flush-edit'))
        return { kind: 'cell', rowId, columnId, selection }
      }
      return
    }
    const row = active.closest<HTMLElement>('[data-block-id]')
    const id = row?.dataset.blockId
    if (!id) return
    if (active instanceof HTMLTextAreaElement && active.matches('[data-code-editor]')) {
      return { kind: 'code', id, selection: snapshotNativeSelection(active) }
    }
    if (!active.matches('.ln-pm-editor')) return
    const handle = handlesRef.current.get(id)
    const start = handle?.domRange(0, 0)?.startContainer
    if (!handle || handle.isComposing() || !start || !active.contains(start)) return
    const selection = handle.selection(true)
    if (!selection) return
    handle.flushPendingChange()
    return { kind: 'text', id, selection: { ...selection, text: richTextToPlainText(handle.getCurrentRichText()) } }
  }

  function restoreSelection(snapshot: BlockSelectionSnapshot): void {
    const root = containerRef.current
    if (!root) return
    const rows = editorRows(root)
    const findRow = (id: string) => {
      const matching = rows.filter(row => row.dataset.blockId === id)
      return matching.length === 1 ? matching[0] : undefined
    }
    if (snapshot.kind === 'cell') {
      const selector = `[data-table-row="${CSS.escape(snapshot.rowId)}"] [data-table-column="${CSS.escape(snapshot.columnId)}"] ${SIMPLE_TABLE_TEXT}`
      const cell = root.querySelector<HTMLElement>(selector)
      if (cell?.closest('[data-block-editor]') === root) restoreTableSelection(cell, snapshot.selection)
      return
    }
    if (snapshot.kind === 'blocks') {
      if (readOnly || !snapshot.ids.every(id => findRow(id))) return
      selectionAnchor.current = snapshot.anchor
      selectionHead.current = snapshot.head
      setSelectedBlockIds(new Set(snapshot.ids))
      root.focus({ preventScroll: true })
      root.ownerDocument.getSelection()?.removeAllRanges()
      return
    }
    if (snapshot.kind === 'range') {
      const { anchor, head } = snapshot
      const a = findRow(anchor.id), b = findRow(head.id)
      const aHandle = handlesRef.current.get(anchor.id), bHandle = handlesRef.current.get(head.id)
      const parts = a && b && aHandle && bHandle && anchor.offset <= aHandle.size() && head.offset <= bHandle.size() &&
        selectionScope(a, subtree.blocks) === selectionScope(b, subtree.blocks)
        ? characterRange(root, a, anchor.offset, b, head.offset, handlesRef.current, subtree.blocks) : []
      if (a && b && parts.length && parts.length === snapshot.parts.length && parts.every((part, index) => {
        const saved = snapshot.parts[index]
        return part.id === saved.id && part.from === saved.from && part.to === saved.to && part.text === saved.text
      })) {
        directedRange.current = { anchor: { row: a, offset: anchor.offset }, head: { row: b, offset: head.offset } }
        characterParts.current = parts
        paint(parts)
        focusCharacterRange(parts, parts[0].id !== anchor.id)
      } else if (b && bHandle) {
        const caret = selectionOffsets(richTextToPlainText(bHandle.getCurrentRichText()), { text: '', anchor: head.offset, head: head.offset }).head
        bHandle.selectRange(caret, caret)
      }
      return
    }
    const row = findRow(snapshot.id)
    if (!row) return
    if (snapshot.kind === 'code') {
      const field = row.querySelector<HTMLTextAreaElement>('textarea[data-code-editor]')
      if (field) restoreNativeSelection(field, snapshot.selection)
      return
    }
    const handle = handlesRef.current.get(snapshot.id)
    if (handle) {
      const { anchor, head } = selectionOffsets(richTextToPlainText(handle.getCurrentRichText()), snapshot.selection)
      handle.selectRange(anchor, head)
    }
  }

  // A database refresh can replace the PM text nodes under a live DOM Range.
  // Rebuild both the paint and the mark summary from the mounted paragraph editors.
  useEffect(() => {
    if (!formatParts || formatParts !== characterParts.current || !directedRange.current) return
    if (committingRange.current && committingRange.current !== formatTail.current) return
    const titles: RichText[] = []
    const fresh: RangePart[] = []
    for (const part of formatParts) {
      if (!part.handle) { fresh.push(part); continue }
      const handle = handlesRef.current.get(part.id)
      const title = handle && part.to <= handle.size() ? handle.slice(part.from, part.to) : undefined
      if (!handle || !title || richTextToPlainText(title) !== part.text) {
        clearRange()
        return
      }
      fresh.push({ ...part, handle, range: handle.domRange(part.from, part.to) })
      titles.push(title)
    }
    paint(fresh)
    const marks = rangeMarkState(titles)
    if (!marks || readOnly) { setRangeBubble(null); return }
    const head = directedRange.current.head
    const headId = head.row.dataset.blockId!
    setRangeBubble({
      blockId: headId, from: fresh[0].from, to: fresh[fresh.length - 1].to,
      activeMarks: marks.active, mixed: marks.mixed,
      anchor: () => {
        const box = handlesRef.current.get(headId)?.caretRectAt(head.offset, verticalGoal.current ?? undefined)
        return box ? new DOMRect(box.left, box.top, Math.max(1, box.right - box.left), box.bottom - box.top)
          : head.row.getBoundingClientRect()
      }
    })
  }, [formatParts, subtree, paint, clearRange, readOnly])

  const extendCharacters = useCallback((direction: RangeDirection, range: DirectedRange, fromNative: boolean, x?: number) => {
    const root = containerRef.current
    if (!root || committingRange.current || rangeComposing.current) return true
    const { anchor, head } = range
    if (anchor.row.closest('[data-block-editor]') !== root || head.row.closest('[data-block-editor]') !== root) return true
    const handleFor = (row: HTMLElement) => {
      const handle = handlesRef.current.get(row.dataset.blockId!)
      // Synced references may render the same block ID twice in this editor.
      const dom = handle?.domRange(0, 0)?.startContainer
      return dom && row.contains(dom) ? handle : undefined
    }
    const handle = handleFor(head.row)
    if (!handle || !handleFor(anchor.row)) return true
    const vertical = direction === 'up' || direction === 'down'
    const backward = direction === 'left' || direction === 'up'
    const goal = vertical ? x ?? verticalGoal.current ?? handle.caretXAt(head.offset) : null
    verticalGoal.current = goal

    let row = head.row
    // The native PM delegates only at its edge. The bridge also owns steps inside its head paragraph.
    let offset = fromNative ? null : direction === 'left' || direction === 'right'
      ? handle.stepGrapheme(head.offset, direction) : handle.stepVisualLine(head.offset, direction, goal!)
    if (offset === null) {
      // Include nested editor roots as stops, without traversing their rows.
      const stops = Array.from(root.querySelectorAll<HTMLElement>('[data-block-id], [data-block-editor]'))
        .filter(el => el.parentElement?.closest('[data-block-editor]') === root)
      const index = stops.indexOf(row)
      if (index < 0) return true
      const neighbor = stops[index + (backward ? -1 : 1)]
      if (!neighbor || selectionScope(row, subtree.blocks) !== selectionScope(neighbor, subtree.blocks)) return true
      const next = handleFor(neighbor)
      if (!next || !TEXT_EDITABLE_TYPES.has(subtree.blocks[neighbor.dataset.blockId!]?.type)) return true
      row = neighbor
      offset = vertical ? next.offsetAtVisualEdge(backward ? 'bottom' : 'top', goal!) : backward ? next.size() : 0
    }
    if (row === anchor.row) {
      clearRange()
      verticalGoal.current = goal
      const native = handleFor(row)!
      native.selectRange(anchor.offset, offset, goal ?? undefined)
      revealCharacterHead(row, native, offset, goal)
      return true
    }
    const parts = characterRange(root, anchor.row, anchor.offset, row, offset, handlesRef.current, subtree.blocks)
    if (!parts.length) return true
    directedRange.current = { anchor, head: { row, offset } }
    characterParts.current = parts
    paint(parts)
    if (fromNative) {
      selectionAnchor.current = null
      selectionHead.current = null
      setSelectedBlockIds(previous => previous.size ? new Set() : previous)
    }
    setBubbleInfo(null)
    focusCharacterRange(parts, parts[0].id !== anchor.row.dataset.blockId)
    revealCharacterHead(row, handleFor(row)!, offset, goal)
    return true
  }, [clearRange, focusCharacterRange, paint, subtree.blocks])

  // Chromium can leave focus on a neutral container when selecting locked text.
  // Only forward a boundary key when both native endpoints belong to the same PM.
  useEffect(() => {
    const root = containerRef.current
    if (!readOnly || !root) return
    const forward = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !selectionDirection(event)) return
      const target = event.target
      if (!(target instanceof HTMLElement) || (target !== document.body && target !== document.documentElement &&
          (target.closest('[data-block-editor]') !== root || !target.matches('[data-block-editor],[data-block-id],[tabindex="-1"]') ||
            target.closest('.ln-pm-editor, input, textarea, button, select, [data-database-view], [data-editor-menu]')))) return
      const native = document.getSelection()
      const node = native?.focusNode
      const pm = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('.ln-pm-editor')
      if (!pm || pm.closest('[data-block-editor]') !== root || !pm.contains(native!.anchorNode)) return
      const key = new KeyboardEvent('keydown', { key: event.key, code: event.code, shiftKey: true, cancelable: true })
      if (!pm.dispatchEvent(key)) { event.preventDefault(); event.stopPropagation() }
    }
    root.ownerDocument.addEventListener('keydown', forward)
    return () => root.ownerDocument.removeEventListener('keydown', forward)
  }, [readOnly])

  const highlightedBlockIds = useMemo(() => {
    const merged = new Set(selectedBlockIds)
    if (actionMenu) merged.add(actionMenu.block.id)
    return merged
  }, [selectedBlockIds, actionMenu])

  const exitListLevel = useCallback(async (block: BlockRecord) => {
    if (block.parent_id !== subtree.root.id && await actions.outdentBlock(block.id)) return
    await actions.turnBlockInto(block.id, 'text')
  }, [actions, subtree.root.id])

  const callbacks: BlockNodeCallbacks = useMemo(
    () => ({
      registerHandle,
      tableActions: actions,

      onUpdateProps: (blockId, patch) => {
        const write = actions.updateBlockProperties(blockId, patch)
        if (patch.title) pendingWrites.current.set(blockId, write)
        void write.then(() => {
          if (pendingWrites.current.get(blockId) === write) pendingWrites.current.delete(blockId)
        }, error => {
          // Keep the failed title write until a newer title supersedes it. A range
          // operation must never use offsets from an editor ahead of its stored text.
          actions.onNotify?.(String(error))
        })
        return write
      },
      onActivateBlock: activateBlock,
      onAddToggleContent: (blockId) => {
        void actions.ensureToggleChild(blockId).then(child => {
          setPendingFocus({ blockId: child.id, position: 'start' })
        }, error => actions.onNotify?.(String(error)))
      },
      onSplitBlock: (blockId, before, after, atStart) => {
        void (async () => {
          const current = subtree.blocks[blockId]
          if (!current) return
          if (atStart) {
            await flushRange([blockId])
            if (locked.current || !handlesRef.current.has(blockId)) return
            // The original editor keeps its caret, formatting, and child blocks.
            const type = isListItem(current.type) ? current.type : 'text'
            await actions.createBlock({
              parentId: current.parent_id,
              beforeId: blockId,
              type,
              ...(type === 'to_do' && { properties: { checked: [['No']] } }),
              ...(type === 'numbered_list' && current.format.list_format && { format: { list_format: current.format.list_format } })
            })
            return
          }
          if (isListItem(current.type) && handlesRef.current.get(blockId)?.size() === 0) {
            await exitListLevel(current)
            return
          }
          const expanded = isToggleBlock(current.type) ? !current.format.toggle_collapsed : undefined
          const next = await actions.splitBlock(blockId, before, after, expanded)
          setPendingFocus({ blockId: next.id, position: 'start' })
        })().catch(error => actions.onNotify?.(String(error)))
      },
      onBackspaceAtStart: (blockId, currentRt) => {
        void (async () => {
          const current = subtree.blocks[blockId]
          if (!current) return
          if (current.type !== 'text') {
            await actions.turnBlockInto(blockId, 'text')
            setPendingFocus({ blockId, position: 'start' })
            return
          }
          // After removing a list marker, the paragraph still belongs to its
          // parent item. A second Backspace removes that indent before merging.
          const parent = subtree.blocks[current.parent_id]
          if (parent && isListItem(parent.type) && await actions.outdentBlock(blockId)) return
          const rows = editorRows(containerRef.current!)
          const idx = rows.findIndex(row => row.dataset.blockId === blockId)
          const prevId = rows[idx - 1]?.dataset.blockId
          if (!prevId) return
          if (!handlesRef.current.has(prevId)) {
            selectRows(containerRef.current!, prevId, prevId)
            return
          }
          const prevBlock = subtree.blocks[prevId]
          if (!prevBlock) return

          const merged = concatRichText(prevBlock.properties.title, currentRt)
          await actions.mergeBlocks(blockId, prevId, merged)
          // The focus snapshot restores the caret at the join after the source unmounts.
        })()
      },
      onDeleteAtEnd: (blockId, currentRt) => {
        void (async () => {
          const rows = editorRows(containerRef.current!)
          const idx = rows.findIndex(row => row.dataset.blockId === blockId)
          const nextId = rows[idx + 1]?.dataset.blockId
          if (idx < 0 || !nextId) return
          if (!handlesRef.current.has(nextId)) {
            selectRows(containerRef.current!, nextId, nextId)
            return
          }
          const nextBlock = subtree.blocks[nextId]
          if (!nextBlock) return
          const merged = concatRichText(currentRt, nextBlock.properties.title)
          await actions.mergeBlocks(nextId, blockId, merged)
        })()
      },
      onIndent: (blockId) => {
        void actions.indentBlock(blockId)
      },
      onOutdent: (blockId) => {
        void actions.outdentBlock(blockId)
      },
      onUndo: actions.onUndo,
      onRedo: actions.onRedo,
      onOpenAttachment: actions.onOpenAttachment,
      onRemoveBrokenBlock: (blockId) => {
        void actions.trashBlock(blockId)
      },
      onExtendSelection: (row, direction, anchor, head, caretX) =>
        extendCharacters(direction, { anchor: { row, offset: anchor }, head: { row, offset: head } }, true, caretX),
      onNavigateVertical: (blockId, direction, caretX) => {
        const idx = visibleEditableIds.indexOf(blockId)
        if (idx < 0) return
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1
        const targetId = visibleEditableIds[targetIdx]
        if (!targetId) return
        handlesRef.current
          .get(targetId)
          ?.focusAtX(caretX, direction === 'up' ? 'bottom' : 'top')
      },
      onNavigateHorizontal: (blockId, direction) => {
        const idx = visibleEditableIds.indexOf(blockId)
        if (idx < 0) return
        const targetIdx = direction === 'prev' ? idx - 1 : idx + 1
        const targetId = visibleEditableIds[targetIdx]
        if (!targetId) return
        if (direction === 'prev') {
          handlesRef.current.get(targetId)?.focusAtEnd()
        } else {
          handlesRef.current.get(targetId)?.focusAtStart()
        }
      },
      consumePlainPaste,
      onPasteMultiLine: (blockId, inserted, from, to) => {
        runRangeEdit(() => pasteParagraphs([blockId], from, to, inserted))
      },
      onPasteImageFile: actions.onPasteImage ? (blockId, file) => {
        runRangeEdit(async () => {
          await flushRange([blockId])
          if (!locked.current) await actions.onPasteImage?.(file, blockId)
        })
      } : undefined,
      onMarkdownPrefix: async (blockId, type, title, listFormat) => {
        try {
          if (type === 'divider') return (await actions.insertTypedDivider(blockId)).version
          const changed = await actions.turnBlockInto(blockId, type, title, listFormat)
          if (type === 'code') setPendingFocus({ blockId, position: 'start', version: changed.version })
          return changed.version
        } catch (error) {
          actions.onNotify?.(String(error))
          throw error
        }
      },
      onSelectionBubble: setBubbleInfo,
      onSlashChange: (info) => {
        if (info) setPlusSlashTarget(null)
        setSlashInfo(info)
      },
      onMentionChange: setMentionInfo,
      onDateClick: setDateTarget,
      onPlusClick: (blockId, rect, above?: boolean) => {
        setSlashInfo(null)
        setPlusSlashTarget({ anchorId: blockId, above, rect })
      },
      onHandleClick: (block, rect, shiftKey) => {
        if (shiftKey) {
          const anchor = selectionAnchor.current ?? block.id
          setActionMenu(null)
          selectRows(containerRef.current!, anchor, block.id)
          return
        }
        if (!selectedBlockIds.has(block.id)) {
          clearBlockSelection()
          selectionAnchor.current = block.id
          selectionHead.current = block.id
        }
        setActionMenu({ block, rect })
      },
      onDragStartBlock: (blockId, copy?: boolean) => {
        const ids = selectedBlockIds.has(blockId) ? selectedBlockIds : new Set([blockId])
        clearPageDrag()
        setDragging({ sourceId: blockId, ids, copy: !!copy })
        if (!actions.registerBlockPageDrag) return
        const sourcePage = subtree.root.id
        const root = containerRef.current
        const session = selectionCommands.current
        const canDropOn = (pageId: string) => {
          if (!root?.isConnected || locked.current || pageId === sourcePage) return false
          const visited = new Set<string>()
          let current: BlockRecord | undefined = subtree.blocks[pageId]
          while (current && !visited.has(current.id)) {
            if (ids.has(current.id)) return false
            visited.add(current.id)
            current = current.parent_table === 'block' ? subtree.blocks[current.parent_id] : undefined
          }
          return true
        }
        releasePageDrag.current = actions.registerBlockPageDrag({
          sourceId: blockId, copy: !!copy, canDropOn,
          dropOn: async (page, alt) => {
            if (!canDropOn(page.id)) return
            const source = [...ids]
            const shouldCopy = !!copy || alt
            try {
              await flushRange(source)
              if (!canDropOn(page.id) || root !== containerRef.current) return
              const moved = await actions.editSelectedBlocks(sourcePage, source,
                { type: shouldCopy ? 'copyTo' : 'moveTo', pageId: page.id }, revealedToggleIds)
              if (!shouldCopy && session === selectionCommands.current) clearBlockSelection()
              if (moved.length) actions.onNotify?.(`已${shouldCopy ? '复制' : '移动'} ${moved.length} 个块到「${page.title}」`)
            } catch (cause) {
              actions.onNotify?.(String(cause))
            }
          }
        })
      },
      onDragEndBlock: () => { clearPageDrag(); setDragging(null) },
      onNavigatePage: actions.onNavigatePage,
      onNavigateOutline: navigateOutline,
      onResizeColumns: (leftColId, rightColId, leftRatio, rightRatio) => {
        void actions.updateBlockFormat(leftColId, { column_ratio: leftRatio })
        void actions.updateBlockFormat(rightColId, { column_ratio: rightRatio })
      },
      renderCollectionView
    }),
    [actions, activateBlock, selectedBlockIds, extendCharacters, exitListLevel, consumePlainPaste, flushRange, pasteParagraphs, runRangeEdit, navigateOutline, registerHandle, renderCollectionView, subtree.blocks, subtree.root.id, visibleEditableIds, clearPageDrag, revealedToggleIds]
  )
  async function dropBlockSelection(targetBlockId: string, zone: BlockDropPlacement, copy: boolean): Promise<void> {
    clearPageDrag()
    setDragging(null)
    if (!dragging || dragging.ids.has(targetBlockId) || locked.current) return
    const { sourceId, ids } = dragging
    const target = subtree.blocks[targetBlockId]
    if (!target) return

    if (zone === 'inside' && !isToggleBlock(target.type)) return
    try {
      const shouldCopy = !!copy || dragging.copy
      if (ids.size > 1) {
        const root = containerRef.current
        const source = [...ids]
        const session = selectionCommands.current
        await flushRange(source)
        if (locked.current || !root?.isConnected || root !== containerRef.current) return
        const result = await actions.editSelectedBlocks(subtree.root.id, source,
          { type: 'drop', targetId: targetBlockId, placement: zone, copy: shouldCopy }, revealedToggleIds)
        if (root === containerRef.current && selectionCommands.current === session &&
            (root.contains(document.activeElement) || document.activeElement === document.body)) {
          root.focus({ preventScroll: true })
          selectionCommands.current = shouldCopy ? { generations: [source, result], index: 1, waitingForCopies: true } :
            { generations: [], index: 0 }
          applyBlockSelection(result)
        }
      } else if (shouldCopy) {
        await actions.duplicateBlockAt(sourceId, targetBlockId, zone)
      } else if (zone === 'left' || zone === 'right') {
        await actions.wrapBlocksInColumns(targetBlockId, sourceId, zone)
      } else {
        await actions.moveBlock({
          blockId: sourceId,
          targetParentId: zone === 'inside' ? target.id : target.parent_id,
          targetParentTable: 'block',
          ...(zone === 'before' ? { beforeId: targetBlockId } : zone === 'after' ? { afterId: targetBlockId } : { expandToggle: true })
        })
      }
    } catch (cause) {
      actions.onNotify?.(String(cause))
    }
  }

  useBlockDrag(containerRef, readOnly ? null : dragging, dropBlockSelection)

  const handleCanvasEmptyClick = async (): Promise<void> => {
    if (readOnly || creatingTail.current || marqueeDragged.current) return
    setSelectedBlockIds(new Set())
    const lastId = pageBody.at(-1)
    const lastBlock = lastId ? subtree.blocks[lastId] : undefined
    if (
      lastBlock &&
      lastBlock.alive &&
      lastBlock.type === 'text' &&
      richTextToPlainText(lastBlock.properties.title) === ''
    ) {
      handlesRef.current.get(lastBlock.id)?.focusAtStart()
      return
    }
    creatingTail.current = true
    try {
      const created = await actions.createBlock({ parentId: subtree.root.id, type: 'text', title: '' })
      setPendingFocus({ blockId: created.id, position: 'start' })
    } finally {
      creatingTail.current = false
    }
  }

  const rootAncestorIds = useMemo(() => new Set([subtree.root.id]), [subtree.root.id])

  const gutterTrigger = (blockId: string, plus: boolean): HTMLElement | null =>
    containerRef.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"] ${plus ? 'button[title*="插入块"]' : 'button[draggable]'}`) ?? null

  const restoreBlockFocus = (id: string): void => {
    const row = containerRef.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`)
    const body = row?.querySelector<HTMLElement>(':scope > [tabindex="-1"]')
    const target = body?.querySelector<HTMLElement>('.ln-pm-editor, textarea, input:not([type="checkbox"])') ?? body
    target?.focus({ preventScroll: true })
  }

  const startSelectionDrag = (e: React.MouseEvent<HTMLDivElement>, fromText: boolean): void => {
    if ((readOnly && !fromText) || e.button !== 0) return
    const target = e.target as Element
    const root = e.currentTarget
    if (target.closest('[data-editor-menu]')) return
    if (target.closest('[data-block-editor]') !== root || target.closest('button, input, textarea, select, video, audio, [role="separator"], [data-database-view], [data-simple-table]')) return
    // A link inside a paragraph is part of the text selection. Navigation links
    // in page blocks and modifier-clicks retain their usual click behavior.
    if (target.closest('a, [data-ln-mention-page]') && (!fromText || !target.closest('.ln-pm-editor') || requestsNewTab(e))) return
    if (Boolean(target.closest('.ln-pm-editor')) !== fromText) return
    setLinkEditor(null)
    selectionCommands.current = { generations: [], index: 0 }
    selectionDrag.current?.abort()
    const drag = new AbortController()
    selectionDrag.current = drag
    // The native selection changes before the pointer reaches the adjacent row.
    // Mounting the toolbar now can cover that row and intercept the release.
    setSelectingWithMouse(fromText)
    drag.signal.addEventListener('abort', () => {
      setSelectingWithMouse(false)
      setMarqueeBox(null)
    }, { once: true })
    const origin = target.closest<HTMLElement>('[data-block-id]')
    const originHandle = origin && handlesRef.current.get(origin.dataset.blockId!)
    const originEditor = target.closest('.ln-pm-editor')
    const enteringText = originEditor && originEditor !== document.activeElement &&
      !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey
    const anchor = originHandle?.positionAt(e.clientX, e.clientY) ?? 0
    clearRange()
    selectionAnchor.current = null
    selectionHead.current = null
    if (selectedBlockIds.size) setSelectedBlockIds(new Set())
    marqueeDragged.current = false
    const startX = e.clientX
    const startY = e.clientY
    let moved = false
    const plainMouseDrag = e.detail === 1 && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey
    let previousBlocks = new Set<string>()
    const scrolling = verticalDragScroll(root, point => {
      if (fromText) updateTextRange(point, undefined, true)
      else updateMarquee(point)
    }, drag.signal)
    const initialScroll = scrolling.scrollTop()

    function updateTextRange({ x, y }: DragPoint, event?: MouseEvent, scrolled = false, finalize = false): void {
      const { top, bottom } = scrolling.bounds()
      const limit = (clientY: number) => Math.max(top + 1, Math.min(bottom - 1, clientY))
      const doc = root.ownerDocument
      let hit = doc.elementFromPoint(x, scrolled ? limit(y) : y)
      // A narrow gap between rows should not stall a range as the document scrolls underneath it.
      if (scrolled && !hit?.closest('[data-block-id]')) {
        const step = y >= startY + initialScroll - scrolling.scrollTop() ? -1 : 1
        hit = doc.elementFromPoint(x, limit(y + 12 * step))
      }
      const row = hit?.closest<HTMLElement>('[data-block-id]')
      if (!row || !origin || hit?.closest('[data-block-editor]') !== root || (!scrolled && !moved && !finalize && row === origin)) return
      const handle = handlesRef.current.get(row.dataset.blockId!)
      if (!handle || !originHandle) return
      event?.preventDefault()
      const head = handle.positionAt(x, scrolled ? limit(y) : y)
      if (directedRange.current?.head.row === row && directedRange.current.head.offset === head) return
      const parts = characterRange(root, origin, anchor, row, head, handlesRef.current, subtree.blocks)
      if (!parts.length) return
      moved = true
      marqueeDragged.current = true
      directedRange.current = { anchor: { row: origin, offset: anchor }, head: { row, offset: head } }
      characterParts.current = parts
      paint(parts)
      setBubbleInfo(null)
    }

    let cachedMarqueeRows: Array<{ id: string; target: HTMLElement }> | null = null
    let pendingMarqueePoint: DragPoint | null = null
    let marqueeRaf = 0
    drag.signal.addEventListener('abort', () => {
      if (marqueeRaf) cancelAnimationFrame(marqueeRaf)
      marqueeRaf = 0
      pendingMarqueePoint = null
      cachedMarqueeRows = null
    }, { once: true })

    function updateMarquee({ x, y }: DragPoint): void {
      if (!moved) root.focus({ preventScroll: true })
      moved = true
      marqueeDragged.current = true

      const anchorY = startY + initialScroll - scrolling.scrollTop()
      const bounds = scrolling.bounds()
      const endY = Math.max(bounds.top, Math.min(bounds.bottom, y))
      const left = Math.min(startX, x), right = Math.max(startX, x)
      const top = Math.min(anchorY, endY), bottom = Math.max(anchorY, endY)
      const visibleLeft = Math.max(left, bounds.left), visibleTop = Math.max(top, bounds.top)
      setMarqueeBox({
        left: visibleLeft,
        top: visibleTop,
        width: Math.max(0, Math.min(right, bounds.right) - visibleLeft),
        height: Math.max(0, Math.min(bottom, bounds.bottom) - visibleTop)
      })

      if (!cachedMarqueeRows) {
        cachedMarqueeRows = []
        for (const el of editorRows(root)) {
          const id = el.dataset.blockId
          if (!id || subtree.blocks[id]?.type === 'column_list') continue
          const body = el.querySelector<HTMLElement>(':scope > [tabindex="-1"]')
          cachedMarqueeRows.push({ id, target: body ?? el })
        }
      }

      const hitIds = new Set<string>()
      for (let i = 0; i < cachedMarqueeRows.length; i++) {
        const entry = cachedMarqueeRows[i]
        const r = entry.target.getBoundingClientRect()
        if (r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom) {
          hitIds.add(entry.id)
        }
      }
      const ordered = [...hitIds]
      const backward = endY < anchorY
      selectionAnchor.current = ordered.at(backward ? -1 : 0) ?? null
      selectionHead.current = ordered.at(backward ? 0 : -1) ?? null
      if (hitIds.size !== previousBlocks.size || ordered.some(id => !previousBlocks.has(id))) {
        previousBlocks = hitIds
        setSelectedBlockIds(hitIds)
      }
    }

    const onMove = (ev: MouseEvent): void => {
      if ((ev.buttons & 1) === 0) return
      const point = { x: ev.clientX, y: ev.clientY }
      if (fromText) updateTextRange(point, ev)
      if (Math.hypot(point.x - startX, point.y - startY) >= 6 || moved) {
        if (!fromText) {
          pendingMarqueePoint = point
          if (!marqueeRaf) {
            marqueeRaf = requestAnimationFrame(() => {
              marqueeRaf = 0
              if (pendingMarqueePoint && !drag.signal.aborted) {
                const pt = pendingMarqueePoint
                pendingMarqueePoint = null
                updateMarquee(pt)
              }
            })
          }
        }
        // A horizontal in-row drag near a viewport edge should select the visible text.
        if (!fromText || moved || Math.abs(point.y - startY) >= 6) scrolling.update(point)
      }
    }

    const finish = (): void => {
      drag.abort()
      if (fromText && moved && characterParts.current.length === 1) {
        const part = characterParts.current[0]
        clearRange()
        part.handle?.selectRange(anchor, anchor === part.from ? part.to : part.from)
      } else if (fromText && moved && rangeInput.current) {
        const parts = characterParts.current
        const backward = parts[0].id !== origin?.dataset.blockId
        focusCharacterRange(parts, backward)
        // ProseMirror can finish native mouse selection after our capture listener.
        // Keep the completed cross-paragraph gesture in control of subsequent keys.
        requestAnimationFrame(() => {
          const focused = document.activeElement
          if (characterParts.current === parts && focused?.matches('.ln-pm-editor') &&
              focused.closest('[data-block-editor]') === root) focusCharacterRange(parts, backward)
        })
      }
    }
    window.addEventListener('mousemove', onMove, { capture: true, signal: drag.signal })
    window.addEventListener('mouseup', ev => {
      if (ev.button !== 0) return
      // The browser may coalesce moves. Use the release point for the last character.
      const release = { x: ev.clientX, y: ev.clientY }
      if (fromText) {
        // Chromium can stop updating an in-paragraph selection during fast drags.
        // Resolve a plain drag's final character from the actual release point.
        const finalize = plainMouseDrag && !originHandle?.isComposing() &&
          Math.hypot(release.x - startX, release.y - startY) >= 6
        updateTextRange(release, ev, false, finalize)
      } else if (moved) updateMarquee(release)
      finish()
      if (fromText && !moved && originHandle) requestAnimationFrame(() => {
        if (selectionDrag.current !== drag || !origin?.isConnected) return
        // Chromium can put the first caret at offset zero when entering from a block selection.
        if (enteringText && ev.detail === 1 && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 2 &&
            document.activeElement === originEditor && !originHandle.isComposing()) {
          const selection = originHandle.selection(true)
          if (selection?.anchor === 0 && selection.head === 0 && anchor > 0) {
            originHandle.selectRange(anchor, anchor)
            return
          }
        }
        originHandle.syncNativeSelection()
      })
    }, { capture: true, signal: drag.signal })
    window.addEventListener('blur', finish, { signal: drag.signal })
  }

  function pasteIntoRange(parts: RangePart[], inserted: string | ClipboardParagraph[]) {
    runRangeEdit(async () => {
      await pasteParagraphs(parts.map(part => part.id), parts[0].from, parts[parts.length - 1].to, inserted)
      if (parts === characterParts.current) clearRange()
    })
  }

  function pasteDatabaseView(event: React.ClipboardEvent<HTMLDivElement>) {
    const insert = actions.pasteDatabaseViewLink
    const target = event.target
    if (!insert || readOnly || event.defaultPrevented || event.clipboardData.files.length || !(target instanceof HTMLElement) ||
        plainPasteTarget.current === target || target.closest('[data-editor-page-id]') !== event.currentTarget ||
        target.closest('[data-simple-table], [data-database-view], [data-editor-menu]')) return
    const link = event.clipboardData.getData('text/plain').trim()
    if (!DATABASE_VIEW_REFERENCE_PREFIXES.some(prefix => link.startsWith(prefix))) return

    const row = target.closest<HTMLElement>('[data-block-id]')
    const anchor = row?.dataset.blockId ? subtree.blocks[row.dataset.blockId] : undefined
    const handle = anchor ? handlesRef.current.get(anchor.id) : undefined
    const atBlock = anchor && target.parentElement === row && target.tabIndex === -1
    const inText = handle && target.closest('.ln-pm-editor')
    if (target !== event.currentTarget && !atBlock && !inText) return
    const selection = inText ? handle.selection() : undefined
    if (inText && (!selection || selection.anchor !== selection.head || handle.isComposing())) return

    event.preventDefault()
    event.stopPropagation()
    const pageId = subtree.root.id
    runRangeEdit(async () => {
      if (anchor) await flushRange([anchor.id])
      if (locked.current || containerRef.current?.dataset.editorPageId !== pageId) return
      const replace = inText && anchor?.type === 'text' && !anchor.content.length && !handle.getCurrentRichText().length
      const block = await insert(link, pageId, anchor ? (replace ? { replaceBlockId: anchor.id } : { afterId: anchor.id }) : undefined)
      setPendingFocus({ blockId: block.id, position: 'start', owner: target, targetType: 'collection_view', version: block.version })
    })
  }

  function copyRange(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const parts = characterParts.current
    if (!parts.length) return false
    event.preventDefault()
    try {
      const depths = new Map<string, number>()
      const paragraphs = parts.map((part): ClipboardParagraph => {
        const block = subtree.blocks[part.id]
        if (!block) throw new Error('The selected block is no longer available.')
        const handle = handlesRef.current.get(part.id)
        if (part.handle && !handle) throw new Error('The selected paragraph is no longer available.')
        handle?.flushPendingChange()
        const depth = (depths.get(block.parent_id) ?? -1) + 1
        depths.set(block.id, depth)
        const type = TEXT_EDITABLE_TYPES.has(block.type) ? block.type as ClipboardParagraph['type'] : 'text'
        return { type, depth, title: handle ? handle.slice(part.from, part.to) : block.properties.title ?? [],
          ...(type === 'to_do' && { checked: richTextToPlainText(block.properties.checked) === 'Yes' }) }
      })
      writeRichClipboard(event.clipboardData, paragraphs)
      return true
    } catch (error) {
      actions.onNotify?.(String(error))
      return false
    }
  }

  const menuSelection = actionMenu && selectedBlockIds.has(actionMenu.block.id) ? [...selectedBlockIds] : []
  const groupMenu = menuSelection.length > 1
  const menuBlocks = groupMenu ? menuSelection.map(id => subtree.blocks[id]).filter(Boolean) : undefined
  const mediaParent = menuBlocks && subtree.blocks[menuBlocks[0]?.parent_id]
  const firstMediaIndex = mediaParent?.content.findIndex(id => selectedBlockIds.has(id)) ?? -1
  const mediaSiblings = mediaParent?.content.slice(firstMediaIndex, firstMediaIndex + menuSelection.length)
  const canArrangeMedia = menuBlocks && firstMediaIndex >= 0 && mediaSiblings?.length === menuSelection.length &&
    mediaSiblings.every(id => selectedBlockIds.has(id)) &&
    mediaColumnLayout(menuBlocks)

  return (
    <div
      ref={containerRef}
      data-block-editor=""
      data-editor-readonly={readOnly || undefined}
      onCopy={event => copySelectedBlocks(event, false)}
      onCut={event => copySelectedBlocks(event, true)}
      onPasteCapture={pasteDatabaseView}
      onKeyDownCapture={event => {
        if (handleSelectedKey(event)) return
        const type = blockTypeShortcut(event.nativeEvent)
        const target = event.target
        const writingSurface = target instanceof HTMLElement && target.closest('[data-block-editor]') === event.currentTarget &&
          !target.matches('.ln-pm-editor[contenteditable="false"]') &&
          !readOnly && !actionMenu && !linkEditor && !slashInfo && !plusSlashTarget && !mentionInfo && !dateTarget
        const rowId = writingSurface ? target.closest<HTMLElement>('[data-block-id]')?.dataset.blockId : undefined
        if (writingSurface && !linkedTarget && selectAllInEditor(event, target, rowId)) return
        if (writingSurface && applyRecentColor(event, target, rowId)) return
        // ProseMirror consumes Esc at the target. Open menus have first refusal in window capture.
        if (rowId && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing &&
            event.nativeEvent.keyCode !== 229 && target instanceof HTMLElement && target.matches('.ln-pm-editor') &&
            !handlesRef.current.get(rowId)?.isComposing()) {
          event.preventDefault()
          event.stopPropagation()
          selectRows(event.currentTarget, rowId, rowId)
          return
        }
        if (type && writingSurface) {
          const ids = target === event.currentTarget ? Array.from(selectedBlockIds) :
            rowId && target.matches('.ln-pm-editor, [data-code-editor]') ? [rowId] : []
          if (ids.length && ids.every(id => {
            const block = subtree.blocks[id]
            return block && (TEXT_EDITABLE_TYPES.has(block.type) || block.type === 'code')
          })) {
            event.preventDefault()
            event.stopPropagation()
            if (ids.some(id => handlesRef.current.get(id)?.isComposing())) return
            const id = ids.length === 1 && rowId && subtree.blocks[rowId].type !== type ? rowId : undefined
            const backward = target instanceof HTMLTextAreaElement && target.selectionDirection === 'backward'
            const position = id && (target instanceof HTMLTextAreaElement ? {
              anchor: backward ? target.selectionEnd : target.selectionStart,
              head: backward ? target.selectionStart : target.selectionEnd
            } : handlesRef.current.get(id)?.selection())
            void flushRange(ids).then(async () => {
              if (locked.current) return
              await actions.turnBlocksInto(ids, type)
              if (id && position) setPendingFocus({ blockId: id, position, owner: target, targetType: type })
            }).catch(error => actions.onNotify?.(String(error)))
            return
          }
        }
        if (event.key !== 'Shift' && !['up', 'down'].includes(selectionDirection(event) ?? '')) verticalGoal.current = null
        plainPasteTarget.current = event.shiftKey && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v'
          ? event.target : null
      }}
      onKeyUpCapture={() => { plainPasteTarget.current = null }}
      onBlurCapture={() => { plainPasteTarget.current = null }}
      data-editor-page-id={subtree.root.id}
      tabIndex={-1}
      onClickCapture={e => {
        if (e.detail && !requestsNewTab(e) && marqueeDragged.current &&
            (e.target as Element).closest('.ln-pm-editor :is(a,[data-ln-mention-page])')) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onMouseDownCapture={e => startSelectionDrag(e, true)}
      onMouseDown={e => startSelectionDrag(e, false)}
      className="relative flex flex-1 flex-col outline-none"
    >
      <div className={`mx-auto flex w-full min-w-0 flex-1 flex-col ${contentClassName ?? ''}`}>
        <div className="relative flex flex-1 flex-col pl-12">
          {allHeadings.length >= 2 && !subtree.root.format.page_hide_outline && (
            <PageOutline key={subtree.root.id} editor={containerRef} headings={allHeadings} onNavigate={navigateOutline} />
          )}
          <textarea
            ref={rangeInput}
            tabIndex={-1}
            aria-label="跨段文字选区"
            className="pointer-events-none absolute h-px w-px opacity-0"
            readOnly={readOnly}
            onCopy={copyRange}
            onPaste={event => {
              const parts = characterParts.current
              if (!parts.length) return
              event.preventDefault()
              const plain = consumePlainPaste(event.target)
              if (readOnly || rangeComposing.current || (committingRange.current && committingRange.current !== formatTail.current)) return
              const image = firstTransferredImage(event.clipboardData, plain)
              if (image && actions.onPasteImage) {
                const pasteImage = actions.onPasteImage
                runRangeEdit(async () => {
                  await flushRange(parts.map(part => part.id))
                  if (!locked.current) await pasteImage(image, parts[0].id)
                })
                return
              }
              const inserted = readEditorPaste(event.clipboardData, plain)
              if (inserted === undefined) return
              const text = event.clipboardData.getData('text/plain')
              const local = !plain && parseWorkspaceLink(text)
              if (local && actions.resolveWorkspaceLink && parts.some(part => part.handle && part.to > part.from)) {
                void actions.resolveWorkspaceLink(workspaceLink(local)).catch(() => undefined).then(target => {
                  if (locked.current || characterParts.current !== parts) return
                  if (target) formatSelection(parts, ['a', workspaceLink(target)], 'set')
                  else pasteIntoRange(parts, inserted)
                })
                return
              }
              const href = plain ? undefined : pastedLinkTarget(text)
              const onlyAddress = typeof inserted === 'string' || (inserted.length === 1 && inserted[0].type === 'text' &&
                richTextToPlainText(inserted[0].title).trim() === href)
              if (href && onlyAddress && parts.some(part => part.handle && part.to > part.from)) {
                formatSelection(parts, ['a', href], 'set')
                return
              }
              pasteIntoRange(parts, inserted)
            }}
            onCut={event => {
              if (!copyRange(event) || readOnly || rangeComposing.current ||
                  (committingRange.current && committingRange.current !== formatTail.current)) return
              pasteIntoRange(characterParts.current, '')
            }}
            onKeyDown={event => {
              if (rangeComposing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
              const mark = rangeShortcut(event)
              if (mark && characterParts.current.length) {
                event.preventDefault()
                event.stopPropagation()
                if (!event.repeat) formatSelection(characterParts.current, mark, 'toggle')
                return
              }
              const direction = selectionDirection(event)
              if (direction && directedRange.current) {
                event.preventDefault()
                event.stopPropagation()
                extendCharacters(direction, directedRange.current, false)
                return
              }
              if (!event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey &&
                  (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                const parts = characterParts.current
                const left = event.key === 'ArrowLeft'
                const edge = left ? parts[0] : parts.at(-1)
                if (edge?.handle && !committingRange.current) {
                  event.preventDefault()
                  const offset = left ? edge.from : edge.to
                  clearRange()
                  edge.handle.selectRange(offset, offset)
                }
                return
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                clearRange()
                containerRef.current?.focus()
              } else if (!readOnly && (!committingRange.current || committingRange.current === formatTail.current) && (event.key === 'Backspace' || event.key === 'Delete')) {
                event.preventDefault()
                event.currentTarget.value = ''
                void replaceCharacters()
              }
            }}
            onCompositionStart={() => { rangeComposing.current = true }}
            onCompositionEnd={() => { rangeComposing.current = false; replaceCharacters() }}
            onInput={event => {
              if (!(event.nativeEvent as InputEvent).isComposing) void replaceCharacters()
            }}
          />
          {linkEditor && !readOnly && (
            <SelectionLinkMenu
              href={linkEditor.href}
              anchor={() => linkEditor.parts.find(part => part.range)?.range?.getBoundingClientRect() ?? linkEditor.rect}
              onSubmit={href => {
                if (linkEditor.parts.length > 1) formatSelection(linkEditor.parts, ['a', href], href ? 'set' : 'unset')
                else {
                  const part = linkEditor.parts[0]
                  if (!locked.current) part.handle?.applyLink(part.from, part.to, href || null)
                }
                setLinkEditor(null)
                if (characterParts.current.length) rangeInput.current?.focus({ preventScroll: true })
                else {
                  const part = linkEditor.parts[0]
                  part.handle?.selectRange(part.to, part.to)
                }
              }}
              onClose={reason => {
                setLinkEditor(null)
                if (reason !== 'escape') return
                if (characterParts.current.length) rangeInput.current?.focus({ preventScroll: true })
                else {
                  const part = linkEditor.parts[0]
                  part.handle?.selectRange(part.to, part.to)
                }
              }}
            />
          )}
          {/* Marquee blue selection box (updated via DOM ref for 0 React re-renders) */}
          <div
            ref={marqueeBoxRef}
            style={{ display: 'none', left: 0, top: 0 }}
            className="pointer-events-none fixed z-40 rounded-xs border border-[var(--accent-blue)]/50 bg-[var(--accent-blue)]/14 will-change-transform"
          />
          {/* Recursive block tree */}
          <WritingFocusTree subtree={subtree} editableIds={visibleEditableIds} handles={handlesRef.current} restore={restoreWritingFocus}>
            <BlockSiblings
              blocks={subtree.blocks}
              siblingIds={pageBody}
              selectedBlockIds={highlightedBlockIds}
              ancestorIds={rootAncestorIds}
              readOnly={readOnly}
              allHeadings={allHeadings}
              callbacks={callbacks}
            />
          </WritingFocusTree>

          {/* Click empty space below last block to start typing */}
          {!readOnly && (
            <div
              onClick={() => void handleCanvasEmptyClick()}
              className="min-h-[180px] flex-1 cursor-text pt-3 text-[14px] text-[var(--text-muted)]/60"
            >
              {pageBody.length === 0 && "Press 'Enter' in title or click here, type '/' for commands..."}
            </div>
          )}
        </div>
      </div>

      {/* Floating Bubble Menu */}
      {rangeBubble && !selectingWithMouse && !rangeBubbleHidden && formatParts === characterParts.current && !linkEditor && !readOnly && (
        <BubbleMenu info={rangeBubble} mixed={rangeBubble.mixed} selectionOwner={rangeInput.current}
          onClose={reason => {
            setRangeBubbleHidden(true)
            if (reason === 'escape') {
              const head = directedRange.current?.head
              clearRange()
              const handle = head && handlesRef.current.get(head.row.dataset.blockId!)
              if (head && handle) handle.selectRange(head.offset, head.offset)
              else containerRef.current?.focus({ preventScroll: true })
            }
          }}
          onToggleMark={mark => {
            formatSelection(formatParts, inlineMarks[mark], 'toggle')
            rangeInput.current?.focus({ preventScroll: true })
          }}
          onSetLink={href => {
            formatSelection(formatParts, ['a', href ?? ''], href ? 'set' : 'unset')
            rangeInput.current?.focus({ preventScroll: true })
          }}
          onSetColor={color => {
            actions.onRememberColor?.(color)
            colorTextRange(formatParts, color)
            rangeInput.current?.focus({ preventScroll: true })
          }}
          onSetFont={font => {
            formatSelection(formatParts, ['f', font ?? 'arial'], font ? 'set' : 'unset')
            rangeInput.current?.focus({ preventScroll: true })
          }}
          onAskAi={
            actions.onAskAi
              ? () => {
                  const selectedText = formatParts
                    .map((part) => part.text.slice(part.from, part.to))
                    .join('\n')
                    .trim()
                  const blockId = formatParts[formatParts.length - 1]?.id ?? rangeBubble.blockId
                  setRangeBubbleHidden(true)
                  actions.onAskAi?.({ blockId, selectedText })
                }
              : undefined
          }
        />
      )}
      {bubbleInfo && !selectingWithMouse && !formatParts && !linkEditor && selectedBlockIds.size === 0 && !readOnly && (
        <BubbleMenu
          info={bubbleInfo}
          onClose={reason => {
            if (reason === 'escape') handlesRef.current.get(bubbleInfo.blockId)?.selectRange(bubbleInfo.to, bubbleInfo.to)
            setBubbleInfo(null)
          }}
          onToggleMark={(mark) => handlesRef.current.get(bubbleInfo.blockId)?.toggleInlineMark(mark)}
          onSetLink={href => {
            const handle = handlesRef.current.get(bubbleInfo.blockId)
            handle?.applyLink(bubbleInfo.from, bubbleInfo.to, href)
            handle?.selectRange(bubbleInfo.from, bubbleInfo.to)
          }}
          onSetColor={color => {
            actions.onRememberColor?.(color)
            handlesRef.current.get(bubbleInfo.blockId)?.setColor(color)
          }}
          onSetFont={font => handlesRef.current.get(bubbleInfo.blockId)?.applyFont(bubbleInfo.from, bubbleInfo.to, font)}
          onAskAi={
            actions.onAskAi
              ? () => {
                  const nativeSel = window.getSelection()?.toString().trim() ?? ''
                  const blockPlain = richTextToPlainText(subtree.blocks[bubbleInfo.blockId]?.properties.title)
                  const selectedText = nativeSel || blockPlain
                  const blockId = bubbleInfo.blockId
                  setBubbleInfo(null)
                  actions.onAskAi?.({ blockId, selectedText })
                }
              : undefined
          }
        />
      )}

      {/* Floating Slash Command Menu */}
      {(slashInfo || plusSlashTarget) && !readOnly && !dateTarget && !pageLinkPicker && !bookmarkPicker && !emojiPicker && (
        <SlashMenu
          query={slashInfo?.query ?? ''}
          searchInput={!!plusSlashTarget}
          allowLinkedDatabase={Boolean(actions.listLinkedDatabaseSources && actions.insertLinkedDatabaseView)}
          allowDatabase={Boolean(actions.createDatabase)}
          allowMove={Boolean(actions.onRequestMoveTo)}
          allowMention={Boolean(actions.onSearchPages)}
          allowBlockFormatting={Boolean(slashInfo && TEXT_EDITABLE_TYPES.has(subtree.blocks[slashInfo.blockId]?.type))}
          anchor={slashInfo?.anchor ?? (() => gutterTrigger(plusSlashTarget!.anchorId, true)?.getBoundingClientRect() ?? plusSlashTarget!.rect)}
          onSelect={item => void handleSelectSlashCommand(item).catch(error => actions.onNotify?.(String(error)))}
          onClose={reason => {
            const owner = plusSlashTarget?.anchorId ?? slashInfo?.blockId
            if (reason === 'escape' && owner) restoreBlockFocus(owner)
            else if (plusSlashTarget) gutterTrigger(plusSlashTarget.anchorId, true)?.focus({ preventScroll: true })
            setSlashInfo(null)
            setPlusSlashTarget(null)
          }}
        />
      )}

      {emojiPicker && !readOnly && <InlineEmojiMenu anchor={emojiPicker.anchor} owner={containerRef.current ?? undefined}
        onSelect={async value => {
          setEmojiPicker(undefined)
          if (locked.current) return false
          const anchor = subtree.blocks[emojiPicker.anchorId]
          if (!anchor) return false
          const { range } = emojiPicker
          if (range) {
            const handle = handlesRef.current.get(anchor.id)
            if (!handle || handle.isComposing() ||
                richTextToPlainText(handle.slice(range.fromPos, range.toPos)) !== '/' + range.query) {
              actions.onNotify?.('命令所在的文字已变化，请重新输入命令。')
              return false
            }
            handle.flushPendingChange()
            handle.replaceCommandText(range.fromPos, range.toPos, value)
            const caret = range.fromPos + value.length
            handle.selectRange(caret, caret)
            handle.flushPendingChange()
            return true
          }
          const owner = document.activeElement
          try {
            const created = await actions.createBlock({ parentId: anchor.parent_id, type: 'text',
              ...(emojiPicker.above ? { beforeId: anchor.id } : { afterId: anchor.id }), properties: { title: [[value]] } })
            setPendingFocus({ blockId: created.id, position: 'end', version: created.version, owner })
            return true
          } catch (error) {
            actions.onNotify?.(String(error))
            return false
          }
        }}
        onClose={reason => {
          setEmojiPicker(undefined)
          if (reason === 'escape') {
            const range = emojiPicker.range
            const handle = handlesRef.current.get(emojiPicker.anchorId)
            if (range && handle) {
              const caret = Math.min(range.toPos, handle.size())
              handle.selectRange(caret, caret)
            } else restoreBlockFocus(emojiPicker.anchorId)
            setSlashInfo(null)
          }
        }} />}

      {dateTarget && !readOnly && (
        <DateMentionMenu anchor={dateTarget.anchor} date={dateTarget.date}
          onSave={date => {
            const changed = handlesRef.current.get(dateTarget.blockId)?.applyDateMention(dateTarget, date)
            setDateTarget(null)
            if (!changed) actions.onNotify?.('日期所在的文字已变化，请重新选择。')
          }}
          onClose={reason => {
            setDateTarget(null)
            if (reason === 'escape') {
              restoreBlockFocus(dateTarget.blockId)
              setSlashInfo(null)
            }
          }} />
      )}

      {pageLinkPicker && actions.onSearchPages && !readOnly && (
        <MentionMenu blockId={pageLinkPicker.anchorId} prefix="@" query="" searchInput
          anchor={pageLinkPicker.anchor} onSearchPages={actions.onSearchPages}
          onSelect={(pageId, title) => {
            const picker = pageLinkPicker
            const label = pageMentionLabel(title)
            const value: RichText = [[label, [['p', pageId, label]]]]
            if (!pageLinkTarget(value)) return
            setPageLinkPicker(undefined)
            runRangeEdit(() => insertFromBlockPicker(picker, 'link_to_page', value))
          }}
          onClose={reason => {
            setPageLinkPicker(undefined)
            if (reason === 'escape') {
              restoreBlockFocus(pageLinkPicker.anchorId)
              setSlashInfo(null)
            }
          }} />
      )}

      {bookmarkPicker && !readOnly && (
        <BookmarkMenu anchor={bookmarkPicker.anchor} onSave={async (href, title) => {
          await insertFromBlockPicker(bookmarkPicker, 'bookmark', [[title, [['a', href]]]])
          setBookmarkPicker(undefined)
        }} onClose={reason => {
          setBookmarkPicker(undefined)
          if (reason === 'escape') {
            restoreBlockFocus(bookmarkPicker.anchorId)
            setSlashInfo(null)
          }
        }} />
      )}

      {linkedTarget && actions.listLinkedDatabaseSources && actions.insertLinkedDatabaseView && (
        <LinkedDatabasePicker onLoad={actions.listLinkedDatabaseSources}
          onInsert={(collectionId, sourceViewId) => {
            const { parentId, beforeId, afterId, replaceBlockId } = linkedTarget
            return actions.insertLinkedDatabaseView!({ collectionId, sourceViewId, parentId, beforeId, afterId, replaceBlockId })
          }}
          onClose={inserted => {
            setLinkedTarget(undefined)
            if (!inserted || !linkedTarget.replaceBlockId) requestAnimationFrame(() => restoreBlockFocus(linkedTarget.anchorId))
          }} />
      )}

      {/* Inline page references */}
      {mentionInfo && actions.onSearchPages && !readOnly && (
        <MentionMenu
          key={`${mentionInfo.blockId}:${mentionInfo.fromPos}:${mentionInfo.prefix}`}
          blockId={mentionInfo.blockId}
          prefix={mentionInfo.prefix}
          query={mentionInfo.query}
          anchor={mentionInfo.anchor}
          onSearchPages={actions.onSearchPages}
          onSelect={(pageId, title) => {
            handlesRef.current
              .get(mentionInfo.blockId)
              ?.insertMention(mentionInfo, pageId, title)
          }}
          onCreate={actions.createReferencedSubpage && mentionInfo.prefix !== '@' &&
            (subtree.root.type === 'page' || subtree.root.type === 'collection_view_page') ? () => {
              const trigger = mentionInfo
              const parentPageId = subtree.root.id
              const create = actions.createReferencedSubpage!
              runRangeEdit(async () => {
                const handle = handlesRef.current.get(trigger.blockId)
                await handle?.createMention(trigger, async expectedText => {
                  await flushRange([trigger.blockId])
                  if (locked.current || containerRef.current?.dataset.editorPageId !== parentPageId) return
                  return create({ parentPageId, sourceBlockId: trigger.blockId, from: trigger.fromPos, to: trigger.toPos, expectedText })
                })
              })
            } : undefined}
          onCreateIn={actions.createReferencedPage && actions.searchPageCreationLocations && mentionInfo.prefix !== '@' &&
            (subtree.root.type === 'page' || subtree.root.type === 'collection_view_page') ? () => {
              if (committingRange.current || locked.current) return
              const { blockId, fromPos, toPos, query } = mentionInfo
              const opener = document.activeElement
              const expectedText = handlesRef.current.get(blockId)?.stagePageCreation(mentionInfo)
              if (expectedText !== undefined) setPageLocationRequest({ opener, title: query.trim(), input: {
                parentPageId: subtree.root.id, sourceBlockId: blockId, from: fromPos, to: toPos, expectedText
              } })
            } : undefined}
          onClose={reason => {
            handlesRef.current.get(mentionInfo.blockId)?.dismissMention()
            if (reason === 'escape') restoreBlockFocus(mentionInfo.blockId)
            setMentionInfo(null)
          }}
        />
      )}

      {pageLocationRequest && actions.searchPageCreationLocations && actions.createReferencedPage && (
        <PageCreationPicker title={pageLocationRequest.title} onSearch={actions.searchPageCreationLocations}
          onSelect={async destination => {
            const { input } = pageLocationRequest
            await flushRange([input.sourceBlockId])
            if (locked.current || containerRef.current?.dataset.editorPageId !== input.parentPageId) {
              throw new Error('原段落已离开当前页面')
            }
            return actions.createReferencedPage!({ ...input, destination })
          }}
          onClose={result => {
            const { input, opener } = pageLocationRequest
            setPageLocationRequest(undefined)
            if (containerRef.current?.dataset.editorPageId !== input.parentPageId ||
                (document.activeElement !== document.body && document.activeElement !== opener)) return
            const handle = handlesRef.current.get(input.sourceBlockId)
            if (result) {
              handle?.showReplacement(result.source.properties.title ?? [], result.caret, result.source.version)
            } else if (handle && richTextToPlainText(handle.getCurrentRichText()) === input.expectedText) {
              handle.selectRange(input.to, input.to)
            } else restoreBlockFocus(input.sourceBlockId)
          }} />
      )}

      {/* Block 6-dot Action Menu */}
      {actionMenu && !readOnly && (
        <BlockActionMenu
          block={actionMenu.block}
          selection={menuBlocks}
          anchor={() => gutterTrigger(actionMenu.block.id, false)?.getBoundingClientRect() ?? actionMenu.rect}
          onTurnInto={(newType) => {
            if (groupMenu) {
              containerRef.current?.focus({ preventScroll: true })
              void flushRange(menuSelection).then(() => actions.turnBlocksInto(menuSelection, newType)).catch(error => actions.onNotify?.(String(error)))
              return
            }
            void actions.turnBlockInto(actionMenu.block.id, newType).then(() => {
              if (newType === 'page') {
                actions.onNavigatePage(actionMenu.block.id)
              }
            })
          }}
          onDuplicate={() => menuSelection.length ? editBlockSelection('duplicate', menuSelection) : void actions.duplicateBlock(actionMenu.block.id)}
          onDelete={() => menuSelection.length ? trashSelectedBlocks() : void actions.trashBlock(actionMenu.block.id)}
          onMoveTo={() => actions.onRequestMoveTo?.(actionMenu.block.id, moveSelection(menuSelection.length ? menuSelection : [actionMenu.block.id]))}
          onArrangeMedia={canArrangeMedia ? () => editBlockSelection({ type: 'arrangeMedia' }, menuSelection) : undefined}
          onSetPdfDisplay={mode => {
            const id = actionMenu.block.id
            gutterTrigger(id, false)?.focus({ preventScroll: true })
            void actions.updateBlockFormat(id, { pdf_display: mode }).catch(error => actions.onNotify?.(String(error)))
          }}
          onComment={
            !groupMenu && actions.onRequestComment
              ? () => actions.onRequestComment?.(actionMenu.block.id)
              : undefined
          }
          onSetBlockColor={color => {
            actions.onRememberColor?.(color)
            if (groupMenu) editBlockSelection({ type: 'color', color: color === 'default' ? undefined : color }, menuSelection)
            else colorBlock(actionMenu.block.id, color)
          }}
          onCopyLink={() => {
            void navigator.clipboard.writeText(
              workspaceLink({ pageId: subtree.root.id, blockId: actionMenu.block.id })
            )
            actions.onNotify?.('已复制块链接到剪贴板')
          }}
          onCreateSyncedRef={!groupMenu && actions.copySyncedLink ? (() => {
            void actions.copySyncedLink!(actionMenu.block.id).then(
              () => actions.onNotify?.('已复制同步块引用'),
              () => actions.onNotify?.('无法复制同步块引用')
            )
          }) : undefined}
          onClose={reason => {
            if (reason === 'escape') {
              if (menuSelection.length) containerRef.current?.focus({ preventScroll: true })
              else restoreBlockFocus(actionMenu.block.id)
            }
            setActionMenu(null)
          }}
        />
      )}
    </div>
  )
})
