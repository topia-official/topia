import { blockTypeShortcut, blockTypeShortcutLabel, MARKDOWN_PREFIX_RULES } from '../rich-text/block-shortcuts.js'
import { useActiveOption, useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { TURN_INTO_OPTIONS } from './BlockActionMenu.js'
import { EDITOR_BACKGROUND_COLORS, EDITOR_TEXT_COLORS, type EditorColor } from '../rich-text/schema.js'
import { colorAliases, normalizeSlashQuery } from './slash-query.js'
import { useInlineEmojiLibrary } from './InlineEmojiMenu.js'
import { useUiText } from '@topia/core/ui-language'
import { slashCommandCopy, slashGroupChinese } from './slash-command-copy.js'
import {
  Calendar,
  Bookmark,
  ChartColumn,
  ClipboardList,
  CheckSquare,
  ChevronRightSquare,
  Code2,
  CornerUpRight,
  Copy,
  File,
  FileText,
  FilePlus2,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  GanttChart,
  ImagePlus,
  Headphones,
  Video,
  Kanban,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  ListTree,
  MessageSquareQuote,
  Minus,
  MoveRight,
  Palette,
  Quote,
  RefreshCw,
  Repeat2,
  Sigma,
  Smile,
  Table2,
  Trash2,
  Type
} from 'lucide-react'
import { TOGGLE_HEADING_TYPES, type BlockType } from '@topia/core/shared'

const GROUPS = ['Basic blocks', 'Lists & Toggles', 'Database & Media', 'Advanced'] as const

export const inlineDatabaseViews = {
  inline_db_table: 'table', inline_db_board: 'board', inline_db_gallery: 'gallery', inline_db_calendar: 'calendar',
  inline_db_list: 'list', inline_db_timeline: 'timeline', inline_db_chart: 'chart', inline_db_form: 'form'
} as const

const slashInlineActions = ['duplicate_block', 'move_block', 'delete_block', 'mention_date',
  'format_picker', 'format_color', 'format_type'] as const

export interface SlashCommandItem {
  id: string
  type: BlockType | 'emoji' | 'upload_asset' | 'upload_image' | 'upload_video' | 'upload_pdf' | 'upload_audio' | keyof typeof inlineDatabaseViews | 'linked_database' | typeof slashInlineActions[number]
  label: string
  description: string
  group: (typeof GROUPS)[number]
  keywords: string[]
  icon: typeof Type
  color?: EditorColor
  turnType?: BlockType
  queryPrefix?: 'color' | 'turn'
}

const colorCommands = [...EDITOR_TEXT_COLORS, ...EDITOR_BACKGROUND_COLORS.filter(color => color.id !== 'default')].map(
  (color): SlashCommandItem => {
    const base = color.id.replace('_background', '')
    const background = color.id !== base
    const alias = colorAliases[base]
    return { type: 'format_color', id: 'color_' + color.id, color: color.id, label: color.label, icon: Palette,
      group: 'Advanced', description: background ? '块背景色' : '块文字颜色',
      keywords: background ? [alias + '背景', color.label] : [alias, color.label] }
  }
)

const turnCommands = TURN_INTO_OPTIONS.map((option): SlashCommandItem => ({
  ...option, type: 'format_type', id: 'turn_' + option.type, turnType: option.type, group: 'Advanced',
  description: '保留当前块内容并转换类型', icon: Repeat2
}))

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'text',
    group: 'Basic blocks',
    type: 'text',
    label: 'Text',
    description: '普通文本段落',
    keywords: ['text', 'plain', 'paragraph', 'p', '段落', '文本'],
    icon: Type
  },
  {
    id: 'table',
    group: 'Basic blocks',
    type: 'table',
    label: 'Table',
    description: '简单表格，按行列输入内容',
    keywords: ['table', 'simple table', '简单表格', '表格'],
    icon: Table2
  },
  {
    id: 'header',
    group: 'Basic blocks',
    type: 'header',
    label: 'Heading 1',
    description: '一级大标题',
    keywords: ['h1', '#', 'heading', 'title', '一级标题', '标题'],
    icon: Heading1
  },
  {
    id: 'sub_header',
    group: 'Basic blocks',
    type: 'sub_header',
    label: 'Heading 2',
    description: '二级标题',
    keywords: ['h2', '##', 'heading', 'subtitle', '二级标题', '标题'],
    icon: Heading2
  },
  {
    id: 'sub_sub_header',
    group: 'Basic blocks',
    type: 'sub_sub_header',
    label: 'Heading 3',
    description: '三级小标题',
    keywords: ['h3', '###', 'heading', '三级标题', '标题'],
    icon: Heading3
  },
  {
    id: 'heading_4',
    group: 'Basic blocks',
    type: 'heading_4',
    label: 'Heading 4',
    description: '四级标题',
    keywords: ['h4', '####', 'heading', '四级标题', '标题'],
    icon: Heading4
  },
  {
    id: 'bulleted_list',
    group: 'Lists & Toggles',
    type: 'bulleted_list',
    label: 'Bulleted list',
    description: '无序项目列表',
    keywords: ['ul', 'bullet', 'list', '列表'],
    icon: List
  },
  {
    id: 'numbered_list',
    group: 'Lists & Toggles',
    type: 'numbered_list',
    label: 'Numbered list',
    description: '有序编号列表',
    keywords: ['ol', 'num', 'number', 'list', '有序列表'],
    icon: ListOrdered
  },
  {
    id: 'to_do',
    group: 'Lists & Toggles',
    type: 'to_do',
    label: 'To-do list',
    description: '带复选框的待办事项',
    keywords: ['todo', 'checkbox', 'task', '待办'],
    icon: CheckSquare
  },
  {
    id: 'toggle',
    group: 'Lists & Toggles',
    type: 'toggle',
    label: 'Toggle list',
    description: '可折叠展开的嵌套块',
    keywords: ['toggle', 'collapse', '折叠'],
    icon: ChevronRightSquare
  },
  ...TOGGLE_HEADING_TYPES.map((type, index): SlashCommandItem => ({
    id: type,
    group: 'Lists & Toggles',
    type,
    label: 'Toggle heading ' + (index + 1),
    description: '保留标题级别的折叠块',
    keywords: ['toggle', 'h' + (index + 1), '折叠标题'],
    icon: ChevronRightSquare
  })),
  {
    id: 'callout',
    group: 'Basic blocks',
    type: 'callout',
    label: 'Callout',
    description: '带图标与背景色的提示块',
    keywords: ['callout', 'info', 'note', '提示'],
    icon: MessageSquareQuote
  },
  {
    id: 'quote',
    group: 'Basic blocks',
    type: 'quote',
    label: 'Quote',
    description: '引用块',
    keywords: ['quote', 'blockquote', '引用'],
    icon: Quote
  },
  {
    id: 'code',
    group: 'Database & Media',
    type: 'code',
    label: 'Code',
    description: '代码块（支持语言标注）',
    keywords: ['code', 'snippet', '代码'],
    icon: Code2
  },
  {
    id: 'equation',
    group: 'Advanced',
    type: 'equation',
    label: 'Block equation',
    description: 'KaTeX 数学公式块',
    keywords: ['math', 'katex', 'latex', 'equation', '公式'],
    icon: Sigma
  },
  {
    id: 'divider',
    group: 'Basic blocks',
    type: 'divider',
    label: 'Divider',
    description: '水平分割线',
    keywords: ['div', 'divider', 'hr', 'line', '分割线'],
    icon: Minus
  },
  {
    id: 'inline_db_list',
    group: 'Database & Media',
    type: 'inline_db_list',
    label: 'List view',
    description: '以列表显示和编辑数据库记录',
    keywords: ['database', 'list view', 'listview', '列表视图'],
    icon: ListTree
  },
  {
    id: 'inline_db_timeline',
    group: 'Database & Media',
    type: 'inline_db_timeline',
    label: 'Timeline view',
    description: '沿时间轴排列记录和日期范围',
    keywords: ['database', 'timeline', 'gantt', '时间线', '甘特图'],
    icon: GanttChart
  },
  {
    id: 'inline_db_chart',
    group: 'Database & Media',
    type: 'inline_db_chart',
    label: 'Chart view',
    description: '以图表汇总数据库记录',
    keywords: ['database', 'chart', 'graph', '图表'],
    icon: ChartColumn
  },
  {
    id: 'inline_db_form', type: 'inline_db_form', group: 'Database & Media', label: 'Form',
    description: '通过表单填写并保存数据库记录',
    keywords: ['form', 'survey', 'responses', '表单', '问卷'], icon: ClipboardList
  },
  {
    id: 'link_to_page', type: 'link_to_page', group: 'Basic blocks', label: 'Link to page',
    description: '插入指向工作区页面的独立链接块',
    keywords: ['link', 'link to page', 'linktopage', 'mention', 'mention page', 'mentionpage', '页面链接', '提及页面', '页面引用'], icon: CornerUpRight
  },
  {
    id: 'mention_date', type: 'mention_date', group: 'Basic blocks', label: 'Inline date',
    description: '插入可编辑的日期、时间或日期范围',
    keywords: ['date', 'inline date', '日期', '时间'], icon: Calendar
  },
  {
    id: 'emoji', type: 'emoji', group: 'Basic blocks', label: 'Emoji',
    description: '在当前位置插入表情', keywords: ['emoji', '表情', '颜文字'], icon: Smile
  },
  {
    id: 'choose_color', type: 'format_picker', queryPrefix: 'color', group: 'Advanced', label: 'Color',
    description: '更改当前块的文字颜色或背景', keywords: ['color', 'colour', '颜色'], icon: Palette
  },
  {
    id: 'choose_turn', type: 'format_picker', queryPrefix: 'turn', group: 'Advanced', label: 'Turn into',
    description: '转换当前块类型', keywords: ['turn', 'convert', '转换'], icon: Repeat2
  },
  {
    id: 'duplicate_block', type: 'duplicate_block', group: 'Advanced', label: 'Duplicate block',
    description: '复制当前块及其子内容',
    keywords: ['duplicate', '复制块'], icon: Copy
  },
  {
    id: 'move_block', type: 'move_block', group: 'Advanced', label: 'Move to',
    description: '将当前块移动到另一页',
    keywords: ['moveto', 'move', '移动到'], icon: MoveRight
  },
  {
    id: 'delete_block', type: 'delete_block', group: 'Advanced', label: 'Move block to Trash',
    description: '将当前块移入回收站',
    keywords: ['delete', 'trash', '删除'], icon: Trash2
  },
  {
    id: 'page',
    group: 'Basic blocks',
    type: 'page',
    label: 'Page',
    description: '在当前位置嵌入子页面',
    keywords: ['page', 'subpage', '子页面', '页面'],
    icon: FilePlus2
  },
  {
    id: 'inline_db_table',
    group: 'Database & Media',
    type: 'inline_db_table',
    label: 'Table view',
    description: '插入内联多视图表格数据库',
    keywords: ['database', 'table', 'db', '数据库', '表格'],
    icon: Table2
  },
  {
    id: 'inline_db_board',
    group: 'Database & Media',
    type: 'inline_db_board',
    label: 'Board view - Inline',
    description: '插入内联看板数据库',
    keywords: ['board', 'kanban', 'database', '看板'],
    icon: Kanban
  },
  {
    id: 'linked_database',
    group: 'Database & Media',
    type: 'linked_database',
    label: 'Linked database view',
    description: '在这里显示已有数据库的记录',
    keywords: ['linked', 'database', 'data source', '链接数据库', '数据源'],
    icon: Link2
  },
  {
    id: 'inline_db_gallery',
    group: 'Database & Media',
    type: 'inline_db_gallery',
    label: 'Gallery view - Inline',
    description: '插入内联画廊数据库',
    keywords: ['gallery', 'cards', 'database', '画廊'],
    icon: LayoutGrid
  },
  {
    id: 'inline_db_calendar',
    group: 'Database & Media',
    type: 'inline_db_calendar',
    label: 'Calendar view - Inline',
    description: '插入内联日历数据库',
    keywords: ['calendar', 'date', 'database', '日历'],
    icon: Calendar
  },
  {
    id: 'synced_block',
    group: 'Advanced',
    type: 'synced_block',
    label: 'Synced block',
    description: '跨页面实时同步内容块',
    keywords: ['sync', 'synced', '同步块'],
    icon: RefreshCw
  },
  {
    id: 'table_of_contents',
    group: 'Advanced',
    type: 'table_of_contents',
    label: 'Table of contents',
    description: '自动生成本页大纲目录',
    keywords: ['table', 'toc', 'outline', '目录', '大纲'],
    icon: ListTree
  },
  {
    id: 'upload_asset',
    group: 'Database & Media',
    type: 'upload_asset',
    label: 'File',
    description: '添加任意类型的本地附件',
    keywords: ['file', 'upload', '附件', '文件'],
    icon: File
  },
  {
    id: 'upload_image',
    group: 'Database & Media',
    type: 'upload_image',
    label: 'Image',
    description: '插入本地图片',
    keywords: ['image', 'img', 'picture', '图片'],
    icon: ImagePlus
  },
  {
    id: 'upload_video',
    group: 'Database & Media',
    type: 'upload_video',
    label: 'Video',
    description: '上传 MP4、MOV、WebM 等本地视频',
    keywords: ['video', 'mp4', 'mov', 'webm', '视频'],
    icon: Video
  },
  {
    id: 'upload_pdf', group: 'Database & Media', type: 'upload_pdf', label: 'PDF',
    description: '在页面内预览本地 PDF', keywords: ['pdf', '文档'], icon: FileText
  },
  {
    id: 'html', group: 'Database & Media', type: 'html', label: 'HTML',
    description: '可折叠的交互式 HTML 预览卡片（支持全屏）',
    keywords: ['html', 'htm', 'widget', 'iframe', 'web', '网页', '交互', '可视化', '动画'],
    icon: Code2
  },
  {
    id: 'bookmark', group: 'Database & Media', type: 'bookmark', label: 'Web bookmark',
    description: '将网址保存为可点击的卡片', keywords: ['book', 'bookmark', 'web', '网页书签', '书签'], icon: Bookmark
  },
  {
    id: 'upload_audio', group: 'Database & Media', type: 'upload_audio', label: 'Audio',
    description: '上传并播放本地音频', keywords: ['audio', 'mp3', 'wav', '音频', '录音'], icon: Headphones
  }
]

interface SlashMenuProps {
  query: string
  anchor: MenuAnchor
  searchInput?: boolean
  allowLinkedDatabase?: boolean
  allowDatabase?: boolean
  allowMove?: boolean
  allowMention?: boolean
  allowBlockFormatting?: boolean
  onSelect: (item: SlashCommandItem) => void
  onClose: (reason: 'outside' | 'escape') => void
}

export function SlashMenu({ query: inlineQuery, anchor, searchInput, allowLinkedDatabase, allowDatabase, allowMove, allowMention, allowBlockFormatting, onSelect, onClose }: SlashMenuProps) {
  const t = useUiText()
  const allowEmoji = Boolean(useInlineEmojiLibrary())
  const [selectedIndex, setSelectedIndex] = useState(0)

  const [localQuery, setLocalQuery] = useState('')
  const query = searchInput ? localQuery : inlineQuery
  const menuRef = useMenuPosition<HTMLDivElement>(anchor, 'below', 320)
  useMenuDismiss(menuRef, onClose, true)
  useActiveOption(menuRef, selectedIndex, query)
  const filtered = useMemo(() => {
    const normalized = normalizeSlashQuery(query)
    const turnPrefix = /^turn(?: into)?(?: |$)/.exec(normalized)
    const colorPrefix = /^colou?r(?: |$)/.exec(normalized)
    const prefix = !searchInput && allowBlockFormatting ? turnPrefix ?? colorPrefix : undefined
    const q = prefix ? normalized.slice(prefix[0].length).trim() : normalized
    const commands = prefix ? (turnPrefix ? turnCommands : colorCommands) :
      !searchInput && allowBlockFormatting && q ? [...SLASH_COMMANDS, ...colorCommands] : SLASH_COMMANDS
    const groups = GROUPS.map(group => commands.filter(cmd => cmd.group === group).flatMap(cmd => {
      if ((!allowLinkedDatabase && cmd.type === 'linked_database') || (!allowDatabase && cmd.type in inlineDatabaseViews) ||
          (!allowMove && cmd.type === 'move_block') || (!allowMention && cmd.type === 'link_to_page') ||
          (searchInput && slashInlineActions.some(type => type === cmd.type)) || (!allowEmoji && cmd.type === 'emoji') ||
          (!allowBlockFormatting && cmd.type === 'format_picker')) return []
      if (!q) return [{ cmd, score: 1 }]
      const terms = [cmd.label, ...cmd.keywords, slashCommandCopy[cmd.id]?.[0] ?? ''].map(normalizeSlashQuery)
      const score = terms.includes(q) ? 3 : terms.some(term => term.startsWith(q)) ? 2 :
        [...terms, cmd.description.toLowerCase()].some(term => term.includes(q)) ? 1 : 0
      return score ? [{ cmd, score }] : []
    }).sort((a, b) => b.score - a.score))
    return groups.sort((a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0)).flatMap(group => group.map(match => match.cmd))
  }, [allowLinkedDatabase, allowDatabase, allowMove, allowMention, allowBlockFormatting, allowEmoji, query, searchInput])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || !menuRef.current?.closest('[data-block-editor]')?.contains(document.activeElement)) return
      const shortcutType = blockTypeShortcut(e)
      if (shortcutType) {
        const shortcut = SLASH_COMMANDS.find(item => item.type === shortcutType)
        if (shortcut) {
          e.preventDefault()
          e.stopPropagation()
          onSelect(shortcut)
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedIndex((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
        )
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        if (filtered[selectedIndex]) onSelect(filtered[selectedIndex])
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [filtered, selectedIndex, onSelect, onClose])

  return (
    <div
      ref={menuRef}
      role="listbox"
      data-editor-menu="slash"
      aria-label={t('块命令', 'Block commands', true)}
      onMouseDown={e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() }}
      className="topia-scroller fixed z-50 max-h-[320px] w-[290px] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-xl"
    >
      <div className="px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)]">
        {t('插入与编辑块', 'Basic & Advanced Blocks', true)}
      </div>
      {searchInput && <input autoFocus aria-label={t('筛选块命令', 'Filter block commands', true)} placeholder={t('筛选块…', 'Filter blocks…', true)}
        className="mb-1 w-full rounded border border-[var(--border-subtle)] bg-transparent px-2 py-1"
        value={localQuery} onChange={event => setLocalQuery(event.target.value)} />}
      {filtered.length === 0 ? (
        <div className="px-3 py-4 text-center text-[12px] text-[var(--text-muted)]">
          {t('未找到匹配的块类型', 'No matching block commands')}
        </div>
      ) : (
        filtered.map((item, idx) => {
          const Icon = item.icon
          const active = idx === selectedIndex
          const shortcutLabel = blockTypeShortcutLabel(item.type)
          const markdown = MARKDOWN_PREFIX_RULES.find(rule => rule.type === item.type)
          const copy = slashCommandCopy[item.turnType ?? item.id]
          const color = item.color?.replace('_background', '')
          const label = t(color ? (colorAliases[color] ?? item.label) + (item.color?.endsWith('_background') ? '背景' : '')
            : copy?.[0] ?? item.label, item.label, true)
          const description = t(item.description, item.turnType ? 'Change the block type' : item.color
            ? 'Change block color' : copy?.[1] ?? item.label)
          return (
            <Fragment key={item.id}>
              {item.group !== filtered[idx - 1]?.group && <div data-command-group={item.group} className="px-2 pt-2 pb-1 text-[11px] text-[var(--text-muted)]">{t(slashGroupChinese[item.group], item.group, true)}</div>}
              <button
                role="option"
                data-command={item.id}
                aria-selected={active}
                type="button"
                onMouseMove={() => setSelectedIndex(idx)}
                onClick={() => onSelect(item)}
                className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${
                  active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] ${item.color ? 'ln-color-' + item.color : ''}`}>
                  {item.color ? 'A' : <Icon size={15} />}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                    {label}
                  </div>
                  <div className="truncate text-[11px] text-[var(--text-muted)]">
                    {description}
                  </div>
                </div>
                <div className="ml-auto flex shrink-0 flex-col items-end gap-0.5 text-[11px] text-[var(--text-muted)]">
                  {shortcutLabel && <kbd data-type-shortcut="">{shortcutLabel}</kbd>}
                  {markdown && (
                    <span className="flex items-center gap-1"
                      title={markdown.space ? t('在空段落输入标记后按空格', 'Type the marker and a space at the start of a paragraph') : t('在空段落输入标记', 'Type the marker at the start of a paragraph')}>
                      <kbd data-markdown-marker="">{markdown.marker}</kbd>
                      {markdown.space && <span aria-label={t('空格', 'Space')}>␣</span>}
                    </span>
                  )}
                </div>
              </button>
            </Fragment>
          )
        })
      )}
    </div>
  )
}
