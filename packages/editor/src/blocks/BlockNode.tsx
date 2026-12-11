import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { lazy, memo, Suspense, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { MediaBlock } from './MediaBlock.js'
import { MediaActionsMenu } from './MediaActionsMenu.js'
import { BookmarkBlock } from './BookmarkBlock.js'
import { BLOCK_DRAG_TYPE } from './use-block-drag.js'
import { SimpleTable } from './SimpleTable.js'
import type { BlockEditorActions } from '../BlockEditor.js'
import { outlineHeadingLevel, type OutlineHeading } from '../menus/PageOutline.js'
import { EquationBlock } from './EquationBlock.js'
import { CodeBlock } from './CodeBlock.js'
import { HtmlBlock } from './HtmlBlock.js'
import {
  CornerUpRight,
  Download,
  FileText,
  GripVertical,
  Plus,
  RefreshCw
} from 'lucide-react'
import {
  orderedListLabel,
  orderedListStyle,
  mediaBlockKind,
  pdfBlockDisplay,
  isWorkspaceAssetUrl,
  MEDIA_FILE_ACCEPT,
  externalLinkUrl,
  isInlineSubpage,
  pageLinkTarget,
  workspaceLink,
  webBookmarkUrl,
  nextListOrdinal,
  isToggleBlock,
  literalTogglePrefix,
  plainTextToRichText,
  requestsNewTab,
  richTextToPlainText,
  type BlockProperties,
  type BlockRecord,
  type BlockType,
  type ClipboardParagraph,
  type RichText
} from '@topia/core/shared'
import {
  RichTextEditor,
  type DateTriggerInfo,
  type MentionTriggerInfo,
  type RichTextEditorHandle,
  type SelectionBubbleInfo,
  type SlashTriggerInfo
} from '../rich-text/RichTextEditor.js'

import { rangeMarkState } from '../rich-text/range-format.js'
import { isEditorColor } from '../rich-text/schema.js'
import type { RangeDirection } from '../rich-text/keyboard-movement.js'
export interface BlockNodeCallbacks {
  tableActions: BlockEditorActions
  registerHandle: (blockId: string, handle: RichTextEditorHandle | null) => void
  onUpdateProps: (blockId: string, patch: BlockProperties) => Promise<BlockRecord>
  onAddToggleContent: (blockId: string) => void
  onActivateBlock: (blockId: string) => boolean
  onSplitBlock: (blockId: string, before: RichText, after: RichText, atStart: boolean) => void
  onBackspaceAtStart: (blockId: string, current: RichText) => void
  onDeleteAtEnd?: (blockId: string, current: RichText) => void
  onIndent: (blockId: string) => void
  onOutdent: (blockId: string) => void
  onUndo?: () => void
  onRedo?: () => void
  onNavigateVertical: (blockId: string, direction: 'up' | 'down', caretX: number) => void
  onExtendSelection: (row: HTMLElement, direction: RangeDirection, anchor: number, head: number, caretX: number) => boolean
  onNavigateHorizontal?: (blockId: string, direction: 'prev' | 'next') => void
  consumePlainPaste: (target: EventTarget | null) => boolean
  onPasteMultiLine?: (blockId: string, text: string | ClipboardParagraph[], from: number, to: number) => void
  onPasteImageFile?: (blockId: string, file: File) => void
  onMarkdownPrefix: (blockId: string, type: BlockType, title: RichText, listFormat?: 'letters') => Promise<number>
  onSelectionBubble: (info: SelectionBubbleInfo | null) => void
  onSlashChange: (info: SlashTriggerInfo | null) => void
  onMentionChange?: (info: MentionTriggerInfo | null) => void
  onDateClick?: (info: DateTriggerInfo) => void
  onPlusClick: (blockId: string, rect: DOMRect, above?: boolean) => void
  onHandleClick: (block: BlockRecord, rect: DOMRect, shiftKey: boolean) => void
  onDragStartBlock: (blockId: string, copy?: boolean) => void
  onDragEndBlock: () => void
  onNavigatePage: (pageId: string, newTab?: boolean) => void
  onNavigateOutline: (blockId: string) => void
  onOpenAttachment?: (sourceUrl: string) => void
  onRemoveBrokenBlock?: (blockId: string) => void
  onFocusBlock?: (blockId: string) => void
  onResizeColumns: (leftColId: string, rightColId: string, leftRatio: number, rightRatio: number) => void
  renderCollectionView?: (block: BlockRecord) => ReactNode
}

interface BlockNodeProps {
  blockId: string
  blocks: Record<string, BlockRecord>
  siblingIds: string[]
  siblingIndex: number
  selectedBlockIds: Set<string>
  ancestorIds: Set<string>
  readOnly?: boolean
  allHeadings: OutlineHeading[]
  callbacks: BlockNodeCallbacks
}

const HEADING_STYLES = [
  { text: 'text-[28px] font-bold leading-[1.28] tracking-[-0.015em]', spacing: 'mt-5 mb-1', gutter: 'top-[24px]' },
  { text: 'text-[21px] font-semibold leading-[1.32] tracking-[-0.01em]', spacing: 'mt-4 mb-0.5', gutter: 'top-[18px]' },
  { text: 'text-[17px] font-semibold leading-[1.38]', spacing: 'mt-3', gutter: 'top-[13px]' },
  { text: 'text-[15px] font-semibold leading-[1.5]', spacing: 'mt-2.5', gutter: 'top-[11px]' }
]

const pageRowClass = 'flex w-full min-w-0 items-start gap-2 rounded-md px-1.5 py-1 text-left text-[16px] leading-6 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
const pageRowIconClass = 'mt-0.5 grid size-5 shrink-0 place-items-center leading-none font-normal'
const pageRowTitleClass = 'min-w-0 wrap-break-word underline decoration-[var(--border-strong)] decoration-1 underline-offset-[3px]'

const PdfBlock = lazy(() => import('./PdfBlock.js'))

export function BlockSiblings(props: Omit<BlockNodeProps, 'blockId' | 'siblingIndex'>) {
  const parents = [...props.ancestorIds].map(id => props.blocks[id]).filter(block => block?.type === 'numbered_list')
  let ordinal = 0
  let previousStyle: ReturnType<typeof orderedListStyle> = '1'
  return props.siblingIds.map((blockId, siblingIndex) => {
    const block = props.blocks[blockId]
    const style = orderedListStyle(parents.length, (parents[0] ?? block)?.format.list_format === 'letters')
    if (block?.alive && block.type === 'numbered_list') {
      if (style !== previousStyle) ordinal = 0
      previousStyle = style
    }
    ordinal = nextListOrdinal(ordinal, block)
    return <BlockNode key={blockId} {...props} blockId={blockId} siblingIndex={siblingIndex} ordinal={orderedListLabel(ordinal, style)} />
  })
}

const BlockNode = memo(function BlockNode({
  ordinal,
  blockId,
  blocks,
  siblingIds,
  siblingIndex,
  selectedBlockIds,
  ancestorIds,
  readOnly,
  allHeadings,
  callbacks
}: BlockNodeProps & { ordinal: string }) {
  const t = useUiText()
  const block = blocks[blockId]
  const rowRef = useRef<HTMLDivElement>(null)
  const editorHandle = useRef<RichTextEditorHandle | null>(null)

  if (!block || !block.alive || isInlineSubpage(block)) return null

  const nextAncestorIds = new Set(ancestorIds)
  nextAncestorIds.add(block.id)

  const isSelected = selectedBlockIds.has(block.id)
  const colorClass = block.format.block_color ? `ln-color-${block.format.block_color}` : ''
  const isToggleType = isToggleBlock(block.type)
  const isCollapsed = Boolean(block.format.toggle_collapsed)
  const emptyToggle = isToggleType && !isCollapsed && !readOnly && !block.content.some(id => blocks[id]?.alive)
  const legacyPrefix = !readOnly && callbacks.tableActions.convertLiteralToggle && literalTogglePrefix(block)
  const nextSibling = legacyPrefix && siblingIds.slice(siblingIndex + 1).find(id => blocks[id]?.alive)
  const legacyToggle = legacyPrefix && (legacyPrefix.type !== 'toggle' || block.content.some(id => blocks[id]?.alive) ||
    (nextSibling && ['bulleted_list', 'numbered_list', 'to_do'].includes(blocks[nextSibling].type)))

  // Column list layout (no outer gutter on column_list itself; columns render their own children)
  if (block.type === 'column_list') {
    const colIds = block.content.filter((cid) => blocks[cid]?.alive)
    const mediaLayout = block.format.media_column_layout
    return (
      <div
        data-block-id={block.id}
        data-column-list=""
        data-media-columns={mediaLayout}
        data-media-column-count={mediaLayout ? colIds.length : undefined}
        className="my-2 flex w-full items-start gap-0"
      >
        {colIds.map((colId, idx) => {
          const col = blocks[colId]
          if (!col) return null
          const ratio = col.format.column_ratio ?? 1 / Math.max(1, colIds.length)
          const nextColId = colIds[idx + 1]
          const nextCol = nextColId ? blocks[nextColId] : undefined

          return (
            <div
              key={col.id}
              data-selection-column=""
              style={mediaLayout ? { '--column-ratio': ratio } as CSSProperties : { flex: `${ratio} 1 0%` }}
              className="flex min-w-0 items-stretch"
            >
              <div className="min-w-0 flex-1 space-y-1 px-1">
                <BlockSiblings
                  blocks={blocks}
                  siblingIds={col.content}
                  selectedBlockIds={selectedBlockIds}
                  ancestorIds={nextAncestorIds}
                  readOnly={readOnly}
                  allHeadings={allHeadings}
                  callbacks={callbacks}
                />
              </div>

              {nextCol && !readOnly && (
                <div
                  data-column-resizer=""
                  role="separator"
                  aria-orientation="vertical"
                  title="拖拽调整列宽"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    const startX = e.clientX
                    const containerWidth =
                      (e.currentTarget.parentElement?.parentElement?.getBoundingClientRect().width ??
                        720)
                    const startLeft = col.format.column_ratio ?? 0.5
                    const startRight = nextCol.format.column_ratio ?? 0.5
                    const total = startLeft + startRight

                    const onMove = (ev: MouseEvent): void => {
                      const delta = (ev.clientX - startX) / containerWidth
                      const nextLeft = Math.min(total - 0.15, Math.max(0.15, startLeft + delta))
                      const nextRight = Number((total - nextLeft).toFixed(4))
                      callbacks.onResizeColumns(
                        col.id,
                        nextCol.id,
                        Number(nextLeft.toFixed(4)),
                        nextRight
                      )
                    }
                    const onUp = (): void => {
                      window.removeEventListener('mousemove', onMove)
                      window.removeEventListener('mouseup', onUp)
                    }
                    window.addEventListener('mousemove', onMove)
                    window.addEventListener('mouseup', onUp)
                  }}
                  className="mx-1 w-2 shrink-0 cursor-col-resize rounded transition-colors hover:bg-[var(--accent-blue)]/40"
                />
              )}
            </div>
          )
        })}
      </div>
    )
  }

  const renderRichText = (placeholder: string, textClassName: string) => (
    <RichTextEditor key="paragraph-editor"
      ref={(handle) => {
        editorHandle.current = handle
        callbacks.registerHandle(block.id, handle)
      }}
      blockId={block.id}
      blockType={block.type}
      blockVersion={block.version}
      value={block.properties.title}
      placeholder={placeholder}
      readOnly={readOnly}
      className={`min-w-0 flex-1 ${textClassName}`}
      onActivateBlock={() => callbacks.onActivateBlock(block.id)}
      onChange={(next) => callbacks.onUpdateProps(block.id, { title: next })}
      onSplit={(before, after, atStart) => callbacks.onSplitBlock(block.id, before, after, atStart)}
      onBackspaceAtStart={(current) => callbacks.onBackspaceAtStart(block.id, current)}
      onDeleteAtEnd={
        callbacks.onDeleteAtEnd
          ? (current) => callbacks.onDeleteAtEnd?.(block.id, current)
          : undefined
      }
      onIndent={() => callbacks.onIndent(block.id)}
      onOutdent={() => callbacks.onOutdent(block.id)}
      onUndo={callbacks.onUndo}
      onRedo={callbacks.onRedo}
      onNavigateVertical={(dir, x) => callbacks.onNavigateVertical(block.id, dir, x)}
      onExtendSelection={(direction, anchor, head, caretX) =>
        rowRef.current ? callbacks.onExtendSelection(rowRef.current, direction, anchor, head, caretX) : false}
      onNavigateHorizontal={
        callbacks.onNavigateHorizontal
          ? (dir) => callbacks.onNavigateHorizontal?.(block.id, dir)
          : undefined
      }
      consumePlainPaste={callbacks.consumePlainPaste}
      onPasteMultiLine={
        callbacks.onPasteMultiLine
          ? (text, from, to) => callbacks.onPasteMultiLine?.(block.id, text, from, to)
          : undefined
      }
      onPasteImageFile={
        callbacks.onPasteImageFile
          ? (file) => callbacks.onPasteImageFile?.(block.id, file)
          : undefined
      }
      onMarkdownPrefix={(type, title, listFormat) => callbacks.onMarkdownPrefix(block.id, type, title, listFormat)}
      onSelectionBubble={callbacks.onSelectionBubble}
      onSlashChange={callbacks.onSlashChange}
      onMentionChange={callbacks.onMentionChange}
      onMentionClick={callbacks.onNavigatePage}
      onDateClick={callbacks.onDateClick}
      resolveWorkspaceLink={callbacks.tableActions.resolveWorkspaceLink}
      onOpenWorkspaceLink={callbacks.tableActions.onOpenWorkspaceLink}
      onOpenExternalLink={callbacks.tableActions.onOpenExternalLink}
      onFocusBlock={callbacks.onFocusBlock}
    />
  )

  // Keep the writing surface mounted while a text shortcut changes the block type.
  const renderWritingRow = (placeholder: string, textStyle: string, rowStyle: string, disclosure = false) => (
    <div className={rowStyle + ' ' + textStyle} data-toggle-title={disclosure ? '' : undefined}>
      {disclosure && (
        <button type="button" onClick={() => callbacks.onActivateBlock(block.id)}
          aria-expanded={!isCollapsed} aria-label={isCollapsed ? t('展开折叠块', 'Expand toggle') : t('收起折叠块', 'Collapse toggle')}
          className="flex h-[1lh] w-[max(20px,1em)] shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          <svg aria-hidden="true" viewBox="0 0 12 12"
            className={`size-[0.8em] transition-transform duration-150 motion-reduce:transition-none ${isCollapsed ? '' : 'rotate-90'}`}>
            <path d="M3 1.75 10 6 3 10.25Z" fill="currentColor" />
          </svg>
        </button>
      )}
      {renderRichText(placeholder, '')}
    </div>
  )

  const headingLevel = outlineHeadingLevel(block.type)
  const heading = headingLevel ? HEADING_STYLES[headingLevel - 1] : undefined
  const renderBody = () => {
    if (heading) {
      return isToggleType
        ? renderWritingRow(t('折叠内容', 'Toggle', true), heading.text, 'flex items-start gap-1 ' + heading.spacing, true)
        : renderWritingRow(t(headingLevel + ' 级标题', 'Heading ' + headingLevel, true), heading.text, heading.spacing)
    }
    switch (block.type) {
      case 'divider':
        return (
          <div className="py-2.5">
            <hr className="border-t border-[var(--border-subtle)]" />
          </div>
        )

      case 'page':
        return (
          <button data-child-page-link=""
            type="button"
            onClick={event => callbacks.onNavigatePage(block.id, requestsNewTab(event))}
            onAuxClick={event => { if (event.button === 1) callbacks.onNavigatePage(block.id, true) }}
            className={pageRowClass}
          >
            <span data-page-row-icon="" aria-hidden="true" className={pageRowIconClass}><PageIcon value={block.format.page_icon} fallback="📄" /></span>
            <span data-page-find-text="" className={pageRowTitleClass}>
              {richTextToPlainText(block.properties.title) || <span data-page-find-ignore="">Untitled</span>}
            </span>
          </button>
        )

      case 'link_to_page': {
        const target = pageLinkTarget(block.properties.title)
        const label = richTextToPlainText(block.properties.title) || '页面链接'
        const open = (newTab: boolean) => {
          if (!target) return
          const openWorkspaceLink = callbacks.tableActions.onOpenWorkspaceLink
          if (openWorkspaceLink) openWorkspaceLink(workspaceLink({ pageId: target }), newTab)
          else callbacks.onNavigatePage(target, newTab)
        }
        return (
          <button type="button" data-page-link-block="" disabled={!target}
            onClick={event => open(requestsNewTab(event))}
            onAuxClick={event => { if (event.button === 1) open(true) }}
            className={pageRowClass + ' disabled:opacity-50'}>
            <span data-page-row-icon="" className={pageRowIconClass + ' ln-page-link-icon'} data-ln-mention-page={target} aria-hidden="true">
              <span data-page-link-arrow="" className="grid">
                <CornerUpRight data-page-link-arrow-outline="" size={11} stroke="#fff" strokeWidth={5} className="col-start-1 row-start-1" />
                <CornerUpRight size={11} strokeWidth={2.4} className="col-start-1 row-start-1" />
              </span>
            </span>
            <span data-page-find-text="" className={pageRowTitleClass}>
              {label}
            </span>
          </button>
        )
      }

      case 'bookmark':
        return <BookmarkBlock block={block} readOnly={readOnly} onOpen={callbacks.tableActions.onOpenExternalLink}
          onSave={title => callbacks.tableActions.updateBlockProperties(block.id, { title })} />

      case 'table':
        return <SimpleTable block={block} blocks={blocks} actions={callbacks.tableActions} readOnly={readOnly}
          consumePlainPaste={callbacks.consumePlainPaste} />

      case 'collection_view':
        return callbacks.renderCollectionView ? (
          <>{callbacks.renderCollectionView(block)}</>
        ) : (
          <div className="my-2 rounded-md border border-[var(--border-subtle)] p-3 text-[13px] text-[var(--text-muted)]">
            Inline database
          </div>
        )

      case 'collection_view_page':
        if (block.format.show_database_inline && callbacks.renderCollectionView) return callbacks.renderCollectionView(block)
        return (
          <button
            type="button"
            onClick={event => callbacks.onNavigatePage(block.id, requestsNewTab(event))}
            onAuxClick={event => { if (event.button === 1) callbacks.onNavigatePage(block.id, true) }}
            className={pageRowClass}
          >
            <span data-page-row-icon="" aria-hidden="true" className={pageRowIconClass}><PageIcon value={block.format.page_icon} fallback="🗂️" /></span>
            <span data-page-find-text="" className={pageRowTitleClass}>
              {richTextToPlainText(block.properties.title) || 'Untitled Database'}
            </span>
          </button>
        )

      case 'image':
      case 'video':
      case 'audio':
      case 'pdf':
      case 'file': {
        const src = block.format.display_source || richTextToPlainText(block.properties.source)
        const title = richTextToPlainText(block.properties.title)
        const kind = mediaBlockKind(block.type, title, src)
        const external = externalLinkUrl(src)
        const local = isWorkspaceAssetUrl(src)
        const dataImage = kind === 'image' && /^data:image\//i.test(src)
        const mediaSource = local || dataImage || /^https?:/.test(external ?? '') ? src : undefined
        const accept = kind && kind !== 'file' ? MEDIA_FILE_ACCEPT[kind] : undefined
        const isPdf = kind === 'pdf'
        const isAudio = kind === 'audio'
        const isVideo = kind === 'video'
        const open = !src ? undefined : () => {
          if (local) callbacks.onOpenAttachment?.(src)
          else if (external) callbacks.tableActions.onOpenExternalLink?.(external)
        }
        const notifyFailure = (error: unknown) => callbacks.tableActions.onNotify?.(error instanceof Error ? error.message : String(error))
        const downloadAsset = callbacks.tableActions.onDownloadAttachment
        const download = local && downloadAsset ? () => downloadAsset(src) : undefined
        const replaceAsset = callbacks.tableActions.onReplaceAttachment
        const replace = !readOnly && replaceAsset ? (file: File) => replaceAsset(block.id, src, file) : undefined
        const replaceMenu = replace ? <MediaActionsMenu accept={accept} onReplace={replace} onError={notifyFailure} /> : undefined
        const copy = kind === 'image' && (local || dataImage) ? callbacks.tableActions.onCopyImage : undefined
        if (isPdf) {
          const pdfSource = local ? src : webBookmarkUrl(src)
          return <Suspense fallback={<div className="ln-media-fallback">正在加载 PDF…</div>}>
            <PdfBlock key={src} source={pdfSource} display={pdfBlockDisplay(block) ?? 'card'}
              title={title} onOpen={pdfSource ? open : undefined} actions={replaceMenu} onDownload={
              download ? () => { void download().catch(notifyFailure) } : undefined
            } />
          </Suspense>
        }
        if (mediaSource && (kind === 'image' || isVideo || isAudio)) {
          return <MediaBlock source={mediaSource} title={title} caption={richTextToPlainText(block.properties.caption)} width={block.format.block_width}
            alignment={block.format.media_alignment} video={isVideo} audio={isAudio} readOnly={readOnly}
            accept={accept} onOpen={open} onCopy={copy}
            onCopyLinkedImage={kind === 'image' && !local && !dataImage ? callbacks.tableActions.onCopyLinkedImage : undefined} onDownload={download} onReplace={replace} onError={notifyFailure}
            onCaption={caption => callbacks.tableActions.updateBlockProperties(block.id, { caption: plainTextToRichText(caption) })}
            onAlignment={alignment => {
              void callbacks.tableActions.updateBlockFormat(block.id, { media_alignment: alignment }).catch(notifyFailure)
            }}
            onResize={width => callbacks.tableActions.updateBlockFormat(block.id, { block_width: width }).catch(notifyFailure)} />
        }
        return (
          <div className="my-1 flex w-full items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-callout)]">
            <button type="button" onClick={open} disabled={!open}
              className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-[13.5px] transition-colors enabled:hover:bg-[var(--bg-hover)]">
              <span className="flex min-w-0 items-center gap-2">
                <FileText size={15} className="shrink-0 text-[var(--text-secondary)]" />
                <span data-page-find-text="" className="truncate">{title || 'Attachment'}</span>
              </span>
              {open && <span className="shrink-0 text-[11.5px] text-[var(--text-muted)]">Open</span>}
            </button>
            {download && <button type="button" className="ln-media-tool mr-1 shrink-0" aria-label="下载附件" title="下载原文件"
              onClick={() => { void download().catch(notifyFailure) }}><Download size={16} aria-hidden /></button>}
            {replaceMenu && <div className="mr-1">{replaceMenu}</div>}
          </div>
        )
      }

      case 'code':
        return <CodeBlock
          language={richTextToPlainText(block.properties.language) || 'typescript'}
          value={richTextToPlainText(block.properties.title)}
          readOnly={readOnly}
          onEdit={value => callbacks.onUpdateProps(block.id, { title: plainTextToRichText(value) })}
          onLanguage={value => callbacks.onUpdateProps(block.id, { language: plainTextToRichText(value) })}
          onError={cause => callbacks.tableActions.onNotify?.(cause instanceof Error ? cause.message : String(cause))}
        />

      case 'html': {
        const htmlSrc = block.format.display_source || richTextToPlainText(block.properties.source)
        const htmlInline = richTextToPlainText(block.properties.caption)
        const htmlTitle = richTextToPlainText(block.properties.title)
        const notifyFailure = (error: unknown) =>
          callbacks.tableActions.onNotify?.(error instanceof Error ? error.message : String(error))
        const replaceAsset = callbacks.tableActions.onReplaceAttachment
        return <HtmlBlock
          title={htmlTitle}
          inlineHtml={htmlInline}
          source={isWorkspaceAssetUrl(htmlSrc) ? htmlSrc : undefined}
          collapsed={block.format.toggle_collapsed === true}
          height={typeof block.format.block_height === 'number' ? block.format.block_height : undefined}
          readOnly={readOnly}
          onToggleCollapsed={collapsed => {
            void callbacks.tableActions.updateBlockFormat(block.id, { toggle_collapsed: collapsed }).catch(notifyFailure)
          }}
          onUpdateTitle={nextTitle => {
            callbacks.onUpdateProps(block.id, { title: plainTextToRichText(nextTitle) })
          }}
          onUpdateInlineHtml={nextHtml => {
            callbacks.onUpdateProps(block.id, { caption: plainTextToRichText(nextHtml), source: [] })
            if (block.format.display_source) {
              void callbacks.tableActions.updateBlockFormat(block.id, { display_source: '' }).catch(notifyFailure)
            }
          }}
          onImportHtmlFile={replaceAsset ? async (file, extractedTitle) => {
            await replaceAsset(block.id, htmlSrc || '', file)
            const patch: BlockProperties = { caption: [] }
            if (!htmlTitle.trim() && extractedTitle) patch.title = plainTextToRichText(extractedTitle)
            callbacks.onUpdateProps(block.id, patch)
          } : undefined}
          onResizeHeight={nextHeight => {
            void callbacks.tableActions.updateBlockFormat(block.id, { block_height: nextHeight }).catch(notifyFailure)
          }}
          onError={notifyFailure}
        />
      }

      case 'equation':
        return <EquationBlock
          value={richTextToPlainText(block.properties.title)}
          readOnly={readOnly}
          onCommit={value => callbacks.onUpdateProps(block.id, { title: plainTextToRichText(value) })}
        />

      case 'table_of_contents':
        return (
          <nav aria-label={t('目录', 'Table of contents', true)} data-inline-outline="" data-page-find-ignore=""
            className="my-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-callout)]/40 px-3.5 py-2.5">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Table of contents
            </div>
            {allHeadings.length === 0 ? (
              <div className="text-[12.5px] text-[var(--text-muted)]">
                添加 Heading 1 / 2 / 3 后将自动生成目录
              </div>
            ) : (
              <div className="space-y-1">
                {allHeadings.map((h) => (
                  <button
                    key={h.id}
                    type="button" data-outline-link={h.id}
                    style={{ paddingInlineStart: (h.level - 1) * 14 }}
                    onClick={() => callbacks.onNavigateOutline(h.id)}
                    className="block max-w-full text-start text-[13px] wrap-anywhere text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--text-primary)]"
                  >
                    {h.text || 'Untitled heading'}
                  </button>
                ))}
              </div>
            )}
          </nav>
        )

      case 'synced_block':
      case 'synced_reference': {
        const sourceId =
          block.type === 'synced_reference'
            ? block.format.synced_source_id || block.id
            : block.id
        if (block.type === 'synced_reference' && ancestorIds.has(sourceId)) {
          return (
            <div className="my-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-[12.5px]">
              <span>检测到循环同步块引用（已自动熔断保护页面渲染）</span>
              {!readOnly && callbacks.onRemoveBrokenBlock && (
                <button
                  type="button"
                  onClick={() => callbacks.onRemoveBrokenBlock?.(block.id)}
                  className="rounded bg-[var(--accent-red)] px-2 py-0.5 text-[11.5px] font-medium text-white"
                >
                  移除损坏引用
                </button>
              )}
            </div>
          )
        }
        const sourceBlock = blocks[sourceId]
        const syncedChildren = sourceBlock?.content ?? []
        const syncedAncestors = new Set(nextAncestorIds)
        syncedAncestors.add(sourceId)
        return (
          <div className="my-2 rounded-lg border border-red-400/50 bg-[var(--bg-canvas)] p-2.5 transition-colors hover:border-red-500">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-red-500/80">
              <RefreshCw size={11} />
              <span>
                {block.type === 'synced_block'
                  ? 'Synced block (Original)'
                  : 'Synced block (Live mirror)'}
              </span>
            </div>
            <div className="space-y-1">
              {syncedChildren.length > 0 ? (
                <BlockSiblings
                  blocks={blocks}
                  siblingIds={syncedChildren}
                  selectedBlockIds={selectedBlockIds}
                  ancestorIds={syncedAncestors}
                  readOnly={readOnly}
                  allHeadings={allHeadings}
                  callbacks={callbacks}
                />
              ) : (
                <div className="text-[12.5px] text-[var(--text-muted)]">
                  空白同步块（在内部添加块即可跨页实时同步）
                </div>
              )}
            </div>
          </div>
        )
      }

      case 'callout':
        return (
          <div
            className="flex items-start gap-2.5 px-3.5 py-3"
          >
            <span className="mt-0.5 shrink-0 text-[18px]">{<PageIcon value={block.format.page_icon} fallback={'💡'} />}</span>
            {renderRichText('Type callout text...', 'text-[15px] leading-[1.6]')}
          </div>
        )

      case 'quote': {
        const inlineColor = rangeMarkState([block.properties.title ?? []])?.active.color
        const ruleColor = isEditorColor(inlineColor) && !inlineColor.endsWith('_background') ? `ln-color-${inlineColor}` : ''
        return (
          <div role="blockquote" className="my-1 flex gap-3.5">
            <span aria-hidden="true" data-quote-rule="" className={`w-[3px] shrink-0 bg-current ${ruleColor}`} />
            {renderRichText('Empty quote', 'py-0.5 text-[15px] leading-[1.6]')}
          </div>
        )
      }

      case 'to_do': {
        const checked = richTextToPlainText(block.properties.checked) === 'Yes'
        return (
          <div className="flex items-start gap-2.5 py-0.5">
            <input
              type="checkbox"
              checked={checked}
              disabled={readOnly}
              onChange={() =>
                callbacks.onUpdateProps(block.id, { checked: [[checked ? 'No' : 'Yes']] })
              }
              className="mt-1.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-blue)]"
            />
            {renderRichText(
              'To-do',
              `text-[15px] leading-[1.6] ${checked ? 'text-[var(--text-muted)] line-through' : ''}`
            )}
          </div>
        )
      }

      case 'bulleted_list':
        return (
          <div className="flex items-start gap-2 py-0.5">
            <span aria-hidden="true" className="flex h-6 w-4 shrink-0 items-center justify-center text-[var(--text-primary)]">
              <span data-list-bullet="" className="size-[6px] rounded-full bg-current" />
            </span>
            {renderRichText('List', 'text-[15px] leading-[1.6]')}
          </div>
        )

      case 'numbered_list': {
        return (
          <div className="flex items-start gap-2 py-0.5">
            <span className="mt-[1px] min-w-[20px] shrink-0 text-right text-[15px] leading-[1.6]">
              {ordinal}.
            </span>
            {renderRichText('List', 'text-[15px] leading-[1.6]')}
          </div>
        )
      }

      case 'toggle':
        return renderWritingRow(t('折叠内容', 'Toggle', true), 'text-[15px] leading-[1.6]', 'flex items-start gap-1 py-0.5', true)

      default:
        return renderWritingRow(t('输入 / 插入内容', 'Press / to insert blocks', true), 'text-[15px] leading-[1.6]', 'py-[2px]')
    }
  }

  const showChildren =
    block.type !== 'table' &&
    block.type !== 'synced_block' &&
    block.type !== 'synced_reference' &&
    block.type !== 'page' &&
    block.content.length > 0 &&
    !(isToggleType && isCollapsed)

  const callout = block.type === 'callout'
  const filled = callout && block.format.block_color?.endsWith('_background')
  const gutterTopClass = heading?.gutter ?? (block.type === 'callout' ? 'top-[12px]' : 'top-[2px]')

  return (
    <div
      ref={rowRef}
      data-block-id={block.id}
      data-block-row=""
      data-top-block={ancestorIds.size === 0 ? '' : undefined}
      data-outline-heading={headingLevel}
      data-synced-mirror={block.type === 'synced_reference' ? '' : undefined}
      data-synced-source-id={block.type === 'synced_reference' ? block.format.synced_source_id : undefined}
      className={`relative flow-root min-h-[26px] -ml-[52px] pl-[52px] rounded-[4px] transition-colors ${callout ? `isolate py-1.5 ${filled ? '' : colorClass}` : ''} ${
        isSelected ? 'bg-[var(--accent-blue)]/14' : ''
      }`}
    >
      {callout && <span aria-hidden="true" data-callout-panel=""
        className={`pointer-events-none absolute inset-y-1.5 right-0 left-[52px] -z-10 rounded-md border ${
          filled ? `border-transparent ${colorClass}` : 'border-[var(--border-strong)] bg-[var(--bg-canvas)]'
        } ${isSelected ? 'after:absolute after:inset-0 after:rounded-[inherit] after:bg-[var(--accent-blue)]/14' : ''}`} />}
      {!readOnly && (
        <div data-block-controls=""
          className={`absolute left-[4px] ${gutterTopClass} flex items-center`}
        >
          <button
            type="button"
            title={t('点击在下方插入块 · ⌥/Alt+点击在上方插入块', 'Insert below · Alt-click to insert above')}
            onClick={(e) => {
              e.stopPropagation()
              callbacks.onPlusClick(block.id, e.currentTarget.getBoundingClientRect(), e.altKey)
            }}
            className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus size={17} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            draggable
            title={t('拖拽移动或拖至左右边缘分栏 · ⌥/Alt+拖拽复制 · 点击打开菜单 · Shift+点击范围选择', 'Drag to move or create columns · Alt-drag to duplicate · Click for actions · Shift-click for a range')}
            onDragStart={(e) => {
              e.stopPropagation()
              e.dataTransfer.effectAllowed = e.altKey ? 'copy' : 'copyMove'
              e.dataTransfer.setData(BLOCK_DRAG_TYPE, block.id)
              callbacks.onDragStartBlock(block.id, e.altKey)
            }}
            onDragEnd={() => callbacks.onDragEndBlock()}
            onClick={(e) => {
              e.stopPropagation()
              callbacks.onHandleClick(block, e.currentTarget.getBoundingClientRect(), e.shiftKey)
            }}
            className="flex h-6 w-5 cursor-grab items-center justify-center rounded-[4px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:cursor-grabbing"
          >
            <GripVertical size={15} strokeWidth={1.7} />
          </button>
        </div>
      )}

      {/* Block content */}
      <div
        className={`${block.type !== 'callout' ? colorClass : ''} ${headingLevel ? 'rounded-sm focus:bg-[var(--accent-blue)]/10 focus:outline-none' : ''} ${legacyToggle ? 'relative pl-6' : ''}`}
        tabIndex={-1}
        onFocusCapture={(event) => {
          const target = event.target
          if (!target.closest('.ln-pm-editor') && target.closest('[data-block-id]') === event.currentTarget.parentElement) {
            callbacks.onFocusBlock?.(block.id)
          }
        }}
        onMouseDown={(event) => {
          if (event.button !== 0 || readOnly || !editorHandle.current) return
          const target = event.target as Element
          if (target.closest('[contenteditable], button, a, input, select, textarea')) return
          const editor = event.currentTarget.querySelector('.ln-pm-editor')
          if (!editor) return
          // The row's padding and list marker belong to this editor as well.
          event.preventDefault()
          event.stopPropagation()
          const rect = editor.getBoundingClientRect()
          editorHandle.current.focusAtX(event.clientX, event.clientY < rect.top + rect.height / 2 ? 'top' : 'bottom')
        }}
      >
        {legacyToggle && (
          <button type="button" aria-expanded="true" aria-label={t('转换并收起折叠块', 'Convert and collapse toggle')}
            className="absolute left-0 top-1 mt-1 flex h-5 w-5 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            onClick={() => callbacks.onActivateBlock(block.id)}>
            <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" className="rotate-90">
              <path d="M3 1.75 10 6 3 10.25Z" fill="currentColor" />
            </svg>
          </button>
        )}
        {renderBody()}
      </div>

      {emptyToggle && (
        <button type="button" data-empty-toggle="" data-page-find-ignore=""
          className="ml-6 block w-[calc(100%-1.5rem)] rounded px-1 py-1 text-left text-[14px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          onClick={() => callbacks.onAddToggleContent(block.id)}>
          {t('展开后还没有内容。点击添加。', 'Empty toggle. Click to add content.', true)}
        </button>
      )}
      {/* Nested child blocks */}
      {showChildren && (
        <div className={`mt-0.5 space-y-0.5 ${callout ? 'mr-3.5 ml-11 pb-3' : 'ml-6'}`}>
          <BlockSiblings
            blocks={blocks}
            siblingIds={block.content}
            selectedBlockIds={selectedBlockIds}
            ancestorIds={nextAncestorIds}
            readOnly={readOnly}
            allHeadings={allHeadings}
            callbacks={callbacks}
          />
        </div>
      )}
    </div>
  )
}, (prev, next) => {
  if (prev.blockId !== next.blockId || prev.ordinal !== next.ordinal || prev.readOnly !== next.readOnly) return false
  if (prev.selectedBlockIds.has(prev.blockId) !== next.selectedBlockIds.has(next.blockId)) return false
  if (prev.ancestorIds.size !== next.ancestorIds.size) return false
  const prevBlock = prev.blocks[prev.blockId]
  const nextBlock = next.blocks[next.blockId]
  if (prevBlock !== nextBlock) return false
  if (!prevBlock) return true
  if (prevBlock.type === 'table_of_contents' || prevBlock.type === 'synced_reference' || prevBlock.type === 'collection_view') return false
  if (prevBlock.content.length > 0) {
    if (prevBlock.type === 'table') {
      return prevBlock.content.every((id) => prev.blocks[id] === next.blocks[id])
    }
    return false
  }
  return prev.callbacks === next.callbacks
})
