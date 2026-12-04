import { isBatchConversionSource, isBatchConversionTarget } from '@topia/core/shared'
import { useUiText } from '@topia/core/ui-language'
import { createSubmenuHover, type Flyout } from './submenu-hover.js'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'
import {
  ChevronRight,
  Columns3,
  Copy,
  CornerUpRight,
  FileText,
  LayoutPanelTop,
  Link,
  MessageSquare,
  Palette,
  PanelTop,
  RefreshCw,
  Repeat2,
  Trash2
} from 'lucide-react'
import {
  TOGGLE_HEADING_TYPES,
  pdfBlockDisplay,
  richTextToPlainText,
  type BlockRecord,
  type BlockType,
  type PdfDisplayMode
} from '@topia/core/shared'
import { EDITOR_BACKGROUND_COLORS, EDITOR_TEXT_COLORS, type EditorColor } from '../rich-text/schema.js'

const BLOCK_TYPE_LABELS: Partial<Record<BlockType, string>> = {
  text: 'Text',
  header: 'Heading 1',
  sub_header: 'Heading 2',
  sub_sub_header: 'Heading 3',
  heading_4: 'Heading 4',
  bulleted_list: 'Bulleted list',
  numbered_list: 'Numbered list',
  to_do: 'To-do list',
  toggle: 'Toggle list',
  toggle_header_1: 'Toggle heading 1',
  toggle_header_2: 'Toggle heading 2',
  toggle_header_3: 'Toggle heading 3',
  toggle_header_4: 'Toggle heading 4',
  callout: 'Callout',
  quote: 'Quote',
  code: 'Code',
  equation: 'Block equation',
  divider: 'Divider',
  page: 'Page',
  synced_block: 'Synced block',
  synced_reference: 'Synced block',
  table: 'Table',
  table_of_contents: 'Table of contents',
  collection_view: 'Database'
}

export const TURN_INTO_OPTIONS: Array<{ type: BlockType; label: string; keywords: string[] }> = [
  { type: 'text', label: 'Text', keywords: ['text', 'paragraph', '段落'] },
  { type: 'header', label: 'Heading 1', keywords: ['h1', 'heading', '标题'] },
  { type: 'sub_header', label: 'Heading 2', keywords: ['h2', 'heading', '标题'] },
  { type: 'sub_sub_header', label: 'Heading 3', keywords: ['h3', 'heading', '标题'] },
  { type: 'heading_4', label: 'Heading 4', keywords: ['h4', 'heading', '标题'] },
  { type: 'page', label: 'Page', keywords: ['page', 'subpage', '页面', '子页面'] },
  { type: 'to_do', label: 'To-do list', keywords: ['todo', 'checkbox', '待办'] },
  { type: 'bulleted_list', label: 'Bulleted list', keywords: ['bullet', 'ul', '列表'] },
  { type: 'numbered_list', label: 'Numbered list', keywords: ['number', 'ol', '有序'] },
  { type: 'toggle', label: 'Toggle list', keywords: ['toggle', '折叠'] },
  ...TOGGLE_HEADING_TYPES.map((type, index) => ({
    type, label: BLOCK_TYPE_LABELS[type]!, keywords: ['toggle', 'h' + (index + 1), '折叠标题']
  })),
  { type: 'code', label: 'Code', keywords: ['code', '代码'] },
  { type: 'quote', label: 'Quote', keywords: ['quote', '引用'] },
  { type: 'callout', label: 'Callout', keywords: ['callout', '提示'] },
  { type: 'equation', label: 'Block equation', keywords: ['math', 'equation', '公式'] }
]

interface BlockActionMenuProps {
  block: BlockRecord
  selection?: BlockRecord[]
  anchor: MenuAnchor
  onTurnInto: (newType: BlockType) => void
  onDuplicate: () => void
  onDelete: () => void
  onMoveTo: () => void
  onComment?: () => void
  onSetBlockColor: (color: EditorColor) => void
  onCopyLink: () => void
  onCreateSyncedRef?: () => void
  onSetPdfDisplay?: (mode: PdfDisplayMode) => void
  onArrangeMedia?: () => void
  onClose: (reason?: 'escape' | 'outside') => void
}

function formatLastEdited(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  const timeStr = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return sameDay ? `Today at ${timeStr}` : `${d.toLocaleDateString()} ${timeStr}`
}

function countWordsAndChars(text: string): { words: number; chars: number } {
  const trimmed = text.trim()
  const chars = text.length
  if (!trimmed) return { words: 0, chars: 0 }
  // Count CJK characters individually + Latin/numeric words
  const cjkCount = (trimmed.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
  const latinPart = trimmed.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').trim()
  const latinWords = latinPart ? latinPart.split(/\s+/).filter(Boolean).length : 0
  return { words: cjkCount + latinWords, chars }
}

function ActionSubmenu({ anchor, onEnter, children }: { anchor: MenuAnchor; onEnter: () => void; children: ReactNode }) {
  const ref = useMenuPosition<HTMLDivElement>(anchor, 'right', 340)
  return <div ref={ref} onMouseEnter={onEnter} data-action-submenu="" role="menu" className="topia-scroller fixed z-50 w-[220px] overflow-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-2xl">{children}</div>
}

export function BlockActionMenu({
  block,
  selection,
  anchor,
  onTurnInto,
  onDuplicate,
  onDelete,
  onMoveTo,
  onComment,
  onSetBlockColor,
  onCopyLink,
  onCreateSyncedRef,
  onSetPdfDisplay,
  onArrangeMedia,
  onClose
}: BlockActionMenuProps) {
  const t = useUiText()
  const [query, setQuery] = useState('')
  const [flyout, setFlyout] = useState<Flyout>('none')
  const hover = useMemo(createSubmenuHover, [])
  useEffect(() => hover.cancel, [hover])
  const searchInputRef = useRef<HTMLInputElement>(null)

  const menuRef = useMenuPosition<HTMLDivElement>(anchor, 'left')
  const subTrigger = useRef<HTMLButtonElement | null>(null)
  const showFlyout = (next: Flyout, trigger?: HTMLButtonElement): void => {
    hover.cancel()
    if (trigger) subTrigger.current = trigger
    setFlyout(next)
  }
  const hoverFlyout = (next: Flyout, trigger?: HTMLButtonElement): void => {
    if (next === flyout) hover.cancel()
    else hover.schedule(next, () => showFlyout(next, trigger))
  }
  const closeSubmenu = (): void => {
    hover.cancel()
    setFlyout('none')
    subTrigger.current?.focus({ preventScroll: true })
  }
  useMenuDismiss(menuRef, reason => {
    hover.cancel()
    if (reason === 'escape' && flyout !== 'none') closeSubmenu()
    else onClose(reason)
  })
  useEffect(() => {
    searchInputRef.current?.focus({ preventScroll: true })
  }, [])

  const plainText = selection ? selection.map(item => richTextToPlainText(item.properties.title)).join('\n') : richTextToPlainText(block.properties.title)
  const stats = useMemo(() => countWordsAndChars(plainText), [plainText])
  const lastEdited = selection?.reduce((latest, item) => Math.max(latest, item.last_edited_time), 0) ?? block.last_edited_time
  const q = query.trim().toLowerCase()

  const filteredTurnInto = useMemo(() => {
    if (block.type === 'table') return []
    const choices = selection ? TURN_INTO_OPTIONS.filter(opt => isBatchConversionTarget(opt.type)) : TURN_INTO_OPTIONS
    if (selection?.some(item => !isBatchConversionSource(item.type))) return []
    if (!q) return choices
    return choices.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) || opt.keywords.some((k) => k.toLowerCase().includes(q))
    )
  }, [block.type, selection, q])

  const primaryActions = useMemo(() => {
    const display = selection ? undefined : pdfBlockDisplay(block)
    const list = [
      ...(onArrangeMedia ? [{
        id: 'arrange_media',
        label: t('并排排列', 'Arrange side by side'),
        shortcut: '',
        icon: Columns3,
        danger: false,
        keywords: ['arrange', 'media', 'columns', 'side by side', '并排', '分栏', '图片', '视频'],
        run: onArrangeMedia
      }] : []),
      ...(display && onSetPdfDisplay ? [{
        id: 'pdf_display',
        label: display === 'inline' ? t('显示为卡片', 'Show as card') : t('显示为内嵌预览', 'Show inline'),
        shortcut: '',
        icon: display === 'inline' ? LayoutPanelTop : PanelTop,
        danger: false,
        keywords: ['pdf', 'display', 'card', 'inline', 'preview', '卡片', '内嵌', '预览'],
        run: () => onSetPdfDisplay(display === 'inline' ? 'card' : 'inline')
      }] : []),
      {
        id: 'copy_link',
        label: 'Copy link to block',
        shortcut: '⌘⌥L',
        icon: Link,
        danger: false,
        keywords: ['link', 'copy', 'url', '链接'],
        run: onCopyLink
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        shortcut: '⌘D',
        icon: Copy,
        danger: false,
        keywords: ['duplicate', 'clone', 'copy', '复制'],
        run: onDuplicate
      },
      {
        id: 'move_to',
        label: 'Move to',
        shortcut: '⌘⇧P',
        icon: CornerUpRight,
        danger: false,
        keywords: ['move', 'relocate', '移动'],
        run: onMoveTo
      },
      {
        id: 'delete',
        label: 'Delete',
        shortcut: 'Del',
        icon: Trash2,
        danger: true,
        keywords: ['delete', 'remove', 'trash', '删除'],
        run: onDelete
      },
      ...(onComment
        ? [
            {
              id: 'comment',
              label: 'Comment',
              shortcut: '⌘⇧M',
              icon: MessageSquare,
              danger: false,
              keywords: ['comment', 'note', '评论'],
              run: onComment
            }
          ]
        : []),
      ...((block.type === 'synced_block' || block.type === 'synced_reference') && onCreateSyncedRef
        ? [
            {
              id: 'sync_ref',
              label: 'Copy and sync',
              shortcut: '',
              icon: RefreshCw,
              danger: false,
              keywords: ['sync', '同步'],
              run: onCreateSyncedRef
            }
          ]
        : [])
    ]
    const available = selection ? list.filter(action => action.id !== 'copy_link') : list
    if (!q) return available
    return available.filter(
      (a) => a.label.toLowerCase().includes(q) || a.keywords.some((k) => k.includes(q))
    )
  }, [block, selection, onComment, onCopyLink, onCreateSyncedRef, onSetPdfDisplay, onArrangeMedia, onDelete, onDuplicate, onMoveTo, q, t])

  return (
    <div ref={menuRef} data-editor-menu="block" role="menu" aria-label="Block actions"
      onMouseMove={event => {
        const element = event.target as HTMLElement
        if (element.closest('[data-action-submenu]')) {
          hover.cancel()
          return
        }
        const trigger = element.closest<HTMLButtonElement>('button[data-submenu]')
        const next = trigger?.dataset.submenu
        if (trigger && (next === 'turnInto' || next === 'color')) hoverFlyout(next, trigger)
        else hoverFlyout('none')
      }}
      onMouseLeave={() => hoverFlyout('none')}
      onClickCapture={hover.cancel}
      onKeyDownCapture={hover.cancel}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        const target = event.target as HTMLElement
        const submenu = target.closest<HTMLElement>('[data-action-submenu]')
        if (event.key === 'ArrowLeft' && flyout !== 'none') {
          event.preventDefault()
          closeSubmenu()
        } else if (event.key === 'ArrowRight' && target instanceof HTMLButtonElement && target.dataset.submenu) {
          event.preventDefault()
          showFlyout(target.dataset.submenu as Flyout, target)
          requestAnimationFrame(() => menuRef.current?.querySelector<HTMLElement>('[data-action-submenu] button')?.focus())
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          const buttons = Array.from((submenu ?? event.currentTarget).querySelectorAll('button'))
            .filter(button => submenu || !button.closest('[data-action-submenu]'))
          const i = buttons.indexOf(target as HTMLButtonElement)
          const direction = event.key === 'ArrowDown' ? 1 : -1
          const next = i < 0 ? (direction > 0 ? 0 : buttons.length - 1) : (i + direction + buttons.length) % buttons.length
          const nextButton = buttons[next]
          if (!nextButton) return
          if (!submenu && flyout !== 'none') {
            const nextFlyout = nextButton.dataset.submenu
            if (nextFlyout === 'turnInto' || nextFlyout === 'color') showFlyout(nextFlyout, nextButton)
            else showFlyout('none')
          }
          nextButton.focus()
        }
      }}
      className="topia-scroller fixed z-50 w-[264px] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 text-[13px] shadow-2xl"
    >
      {/* Search actions input */}
      <div className="mb-2">
        <input
          ref={searchInputRef}
          type="text"
          value={query}
          onChange={e => { showFlyout('none'); setQuery(e.target.value) }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (primaryActions[0]) {
                primaryActions[0].run()
                onClose()
              } else if (filteredTurnInto[0]) {
                onTurnInto(filteredTurnInto[0].type)
                onClose()
              }
            }
          }}
          placeholder="Search actions..."
          className="selectable-text w-full rounded-md border border-[var(--accent-blue)]/70 bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:ring-2 focus:ring-[var(--accent-blue)]/25 focus:outline-none"
        />
      </div>

      {/* Block type label */}
      <div className="px-2 pb-1 text-[11.5px] font-medium text-[var(--text-muted)]">
        {selection ? selection.length + ' blocks' : BLOCK_TYPE_LABELS[block.type] ?? block.type}
      </div>

      {/* Turn into + Color flyout triggers */}
      {!q && (
        <div className="mb-1 space-y-0.5">
          {filteredTurnInto.length > 0 && <div className="relative">
            <button
              type="button"
              data-submenu="turnInto" aria-haspopup="menu" aria-expanded={flyout === 'turnInto'}
              onClick={event => showFlyout('turnInto', event.currentTarget)}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[var(--text-primary)] transition-colors ${
                flyout === 'turnInto' ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Repeat2 size={15} className="text-[var(--text-secondary)]" />
                <span>Turn into</span>
              </span>
              <ChevronRight size={14} className="text-[var(--text-muted)]" />
            </button>

            {flyout === 'turnInto' && (
              <ActionSubmenu onEnter={hover.cancel} anchor={() => subTrigger.current?.getBoundingClientRect() ?? anchor()}>
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                  Turn into
                </div>
                {filteredTurnInto.map((opt) => (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => {
                      onTurnInto(opt.type)
                      onClose()
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)] ${
                      (selection ? selection.every(item => item.type === opt.type) : block.type === opt.type)
                        ? 'font-medium text-[var(--accent-blue)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {opt.type === 'page' && <FileText size={13} className="opacity-75" />}
                      <span>{opt.label}</span>
                    </span>
                    {(selection ? selection.every(item => item.type === opt.type) : block.type === opt.type) && <span>✓</span>}
                  </button>
                ))}
              </ActionSubmenu>
            )}
          </div>}

          <div className="relative">
            <button
              type="button"
              data-submenu="color" aria-haspopup="menu" aria-expanded={flyout === 'color'}
              onClick={event => showFlyout('color', event.currentTarget)}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[var(--text-primary)] transition-colors ${
                flyout === 'color' ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Palette size={15} className="text-[var(--text-secondary)]" />
                <span>Color</span>
              </span>
              <ChevronRight size={14} className="text-[var(--text-muted)]" />
            </button>

            {flyout === 'color' && (
              <ActionSubmenu onEnter={hover.cancel} anchor={() => subTrigger.current?.getBoundingClientRect() ?? anchor()}>
                <div className="mb-1 px-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
                  TEXT COLOR
                </div>
                <div className="mb-2 space-y-0.5">
                  {EDITOR_TEXT_COLORS.map((c) => (
                    <button
                      key={c.id}
                      data-color-id={c.id}
                      type="button"
                      onClick={() => {
                        onSetBlockColor(c.id)
                        onClose()
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                    >
                      <span
                        className={`ln-color-${c.id} inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-subtle)] text-[12px] font-semibold`}
                      >
                        A
                      </span>
                      <span className="text-[var(--text-primary)]">{c.label}</span>
                    </button>
                  ))}
                </div>
                <div className="mb-1 px-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
                  BACKGROUND COLOR
                </div>
                <div className="space-y-0.5">
                  {EDITOR_BACKGROUND_COLORS.map((c) => (
                    <button
                      key={c.id}
                      data-color-id={c.id}
                      type="button"
                      onClick={() => {
                        onSetBlockColor(c.id)
                        onClose()
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                    >
                      <span
                        className={`ln-color-${c.id} inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-subtle)] text-[12px] font-semibold`}
                      >
                        A
                      </span>
                      <span className="text-[var(--text-primary)]">{c.label}</span>
                    </button>
                  ))}
                </div>
              </ActionSubmenu>
            )}
          </div>
        </div>
      )}

      {/* Primary actions */}
      <div
        className="space-y-0.5 border-t border-[var(--border-subtle)] pt-1.5"
      >
        {primaryActions.map((act) => {
          const Icon = act.icon
          return (
            <button
              key={act.id}
              data-action={act.id}
              type="button"
              onClick={() => {
                act.run()
                onClose()
              }}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 transition-colors hover:bg-[var(--bg-hover)] ${
                act.danger ? 'text-[var(--accent-red)]' : 'text-[var(--text-primary)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon size={15} className={act.danger ? '' : 'text-[var(--text-secondary)]'} />
                <span>{act.label}</span>
              </span>
              {act.shortcut && (
                <span className="text-[11px] text-[var(--text-muted)]">{act.shortcut}</span>
              )}
            </button>
          )
        })}

        {/* When searching, also surface matching Turn Into options directly */}
        {q && filteredTurnInto.length > 0 && (
          <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
            <div className="px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-muted)]">
              Turn into
            </div>
            {filteredTurnInto.slice(0, 5).map((opt) => (
              <button
                key={opt.type}
                type="button"
                onClick={() => {
                  onTurnInto(opt.type)
                  onClose()
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Repeat2 size={13} className="text-[var(--text-muted)]" />
                <span>Turn into {opt.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Footer metadata (Last edited + word/char count) */}
      <div className="mt-2 border-t border-[var(--border-subtle)] px-2 pt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
        <div>Last edited {formatLastEdited(lastEdited)}</div>
        <div>
          {stats.words} {stats.words === 1 ? 'word' : 'words'}, {stats.chars}{' '}
          {stats.chars === 1 ? 'character' : 'characters'}
        </div>
      </div>
    </div>
  )
}
