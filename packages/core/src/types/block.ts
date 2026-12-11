import type { InlineFontId } from '../inline-fonts.js'
import { parseWorkspaceLink, workspaceLink } from '../workspace-link.js'

export const SYNCED_REFERENCE_PREFIX = 'topia-sync://v1/'
export const SYNCED_REFERENCE_PREFIXES = [SYNCED_REFERENCE_PREFIX, 'localnotion-sync://v1/'] as const

export const HEADING_TYPES = ['header', 'sub_header', 'sub_sub_header', 'heading_4'] as const
export const TOGGLE_HEADING_TYPES = ['toggle_header_1', 'toggle_header_2', 'toggle_header_3', 'toggle_header_4'] as const

type HeadingType = typeof HEADING_TYPES[number]
type ToggleHeadingType = typeof TOGGLE_HEADING_TYPES[number]

export type BlockType =
  | 'page'
  | 'link_to_page'
  | 'text'
  | HeadingType
  | 'bulleted_list'
  | 'numbered_list'
  | 'to_do'
  | 'toggle'
  | ToggleHeadingType
  | 'callout'
  | 'quote'
  | 'code'
  | 'equation'
  | 'divider'
  | 'table'
  | 'table_row'
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'pdf'
  | 'bookmark'
  | 'embed'
  | 'html'
  | 'column_list'
  | 'column'
  | 'synced_block'
  | 'synced_reference'
  | 'collection_view'
  | 'collection_view_page'
  | 'table_of_contents'
  | 'button'

export function isToggleBlock(type: BlockType): boolean {
  return type === 'toggle' || TOGGLE_HEADING_TYPES.some(heading => heading === type)
}

export type BlockSelectionCommand = 'duplicate' | 'indent' | 'outdent' | 'moveUp' | 'moveDown'
  | { type: 'moveTo'; pageId: string } | { type: 'moveToSpace'; spaceId: string } | { type: 'color'; color?: string }
  | { type: 'copyTo'; pageId: string }
  | { type: 'drop'; targetId: string; placement: BlockDropPlacement; copy: boolean }
  | { type: 'arrangeMedia' }

export interface SlashBlockFormatInput {
  blockId: string
  from: number
  query: string
  change: { kind: 'color'; value?: string } | { kind: 'type'; value: BlockType }
}

export type ParentTable = 'space' | 'block' | 'collection'
export type BlockDropPlacement = 'before' | 'after' | 'left' | 'right' | 'inside'

export interface DateMention {
  type: 'date' | 'datetime' | 'daterange' | 'datetimerange'
  start_date: string
  date_format?: 'relative'
  end_date?: string
  start_time?: string
  end_time?: string
  time_zone?: string
}

export type RichTextDecoration =
  | ['b']
  | ['i']
  | ['s']
  | ['_']
  | ['c']
  | ['h', string]
  | ['f', InlineFontId]
  | ['a', string]
  | ['p', pageId: string, labelSnapshot?: string]
  | ['d', DateMention]
  | ['e', string]
  | ['m', string]

export type RichTextSegment = [text: string] | [text: string, decorations: RichTextDecoration[]]

export type RichText = RichTextSegment[]

export function pageLinkTarget(title: RichText | undefined): string | undefined {
  const first = title?.[0]
  const mark = first?.[1]?.[0]
  if (title?.length === 1 && first?.[0] && first[1]?.length === 1 && mark?.[0] === 'p' &&
      parseWorkspaceLink(workspaceLink({ pageId: mark[1] }))) return mark[1]
}

export interface TextFormatRange {
  blockId: string
  from: number
  to: number
}

export type TextFormatMark = Extract<RichTextDecoration,
  ['b'] | ['i'] | ['_'] | ['s'] | ['c'] | ['a', string] | ['h', string] | ['f', InlineFontId]>
export type TextFormatMode = 'toggle' | 'set' | 'unset'

export type ClipboardParagraphFormat = Pick<BlockFormat, 'block_color' | 'toggle_collapsed' | 'page_icon' | 'list_format'>

export interface ClipboardParagraph {
  type: 'text' | HeadingType | 'bulleted_list' | 'numbered_list' |
    'to_do' | 'quote' | 'toggle' | 'callout' | ToggleHeadingType | 'table' | 'link_to_page' | 'bookmark'
  title: RichText
  depth?: number
  format?: ClipboardParagraphFormat
  checked?: boolean
  table?: ClipboardSimpleTable
}

export interface ClipboardSimpleTable {
  columns: { width?: number; alignment?: SimpleTableAlignment }[]
  rows: { value: RichText; colors?: SimpleTableCellColors }[][]
  merges: { top: number; left: number; bottom: number; right: number }[]
  headerRow: boolean
  headerColumn: boolean
  fitWidth: boolean
}

export interface BlockProperties {
  title?: RichText
  checked?: RichText
  language?: RichText
  caption?: RichText
  source?: RichText
  link?: RichText
  description?: RichText
  [propertyId: string]: unknown
}

export type PageFont = 'default' | 'serif' | 'mono'

export interface SimpleTableRange {
  rowIds: string[]
  columnIds: string[]
}

export const SIMPLE_TABLE_COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const
export type SimpleTableColor = typeof SIMPLE_TABLE_COLORS[number]

export interface SimpleTableCellColors {
  text?: SimpleTableColor
  background?: SimpleTableColor
}

export type SimpleTableAlignment = 'left' | 'center' | 'right'

export type SimpleTableCellEdit =
  | { type: 'clearCells' }
  | { type: 'colorCells'; channel: keyof SimpleTableCellColors; color: SimpleTableColor | null }

export type SimpleTableEdit =
  | { type: 'merge'; range: SimpleTableRange }
  | { type: 'unmerge'; range: SimpleTableRange }
  | (SimpleTableCellEdit & { range: SimpleTableRange; expectedVersion: number })
  | { type: 'deleteRow' | 'deleteColumn'; id: string; expectedVersion?: number }
  | { type: 'insertRow' | 'insertColumn'; id: string; side: 'before' | 'after'; expectedVersion: number }
  | { type: 'setHeader'; axis: 'row' | 'column'; id: string; enabled: boolean; expectedVersion: number }
  | { type: 'moveTrack'; axis: 'row' | 'column'; id: string; target: string; side: 'before' | 'after'; expectedVersion: number }
  | { type: 'resize'; expectedVersion: number; rows: number; columns: number; fittedWidths?: number[] }

export interface DatabaseTemplateRepeat {
  frequency: 'day' | 'week' | 'month' | 'year'
  interval: number
  startDay: string
  time: string
  timeZone: string
  dateProperty?: string
}

export type MediaAlignment = 'left' | 'center' | 'right'
export type MediaColumnLayout = 'images' | 'videos'
export type PdfDisplayMode = 'inline' | 'card'

export interface BlockFormat {
  list_format?: 'letters'
  page_icon?: string
  page_inline_parent_id?: string
  page_cover?: string
  page_cover_position?: number
  page_full_width?: boolean
  page_small_text?: boolean
  page_hide_outline?: boolean
  page_font?: PageFont
  page_locked?: boolean
  database_template_applied?: boolean
  database_template_title_date?: 'today'
  database_template_date_property?: string
  database_template_repeat?: DatabaseTemplateRepeat
  block_color?: string
  column_ratio?: number
  media_column_layout?: MediaColumnLayout
  block_width?: number
  media_alignment?: MediaAlignment
  pdf_display?: PdfDisplayMode
  block_height?: number
  table_block_cell_merges?: SimpleTableRange[]
  table_block_column_widths?: Record<string, number>
  table_block_column_alignments?: Record<string, SimpleTableAlignment>
  table_row_cell_colors?: Record<string, SimpleTableCellColors>
  display_source?: string
  toggle_collapsed?: boolean
  synced_source_id?: string
  collection_id?: string
  show_database_inline?: boolean
  view_ids?: string[]
  is_favorite?: boolean
  [key: string]: unknown
}

export interface BlockRecord {
  id: string
  type: BlockType
  parent_id: string
  parent_table: ParentTable
  content: string[]
  properties: BlockProperties
  format: BlockFormat
  alive: boolean
  version: number
  created_time: number
  last_edited_time: number
}

export function isInlineSubpage(block: BlockRecord | undefined): boolean {
  return block?.type === 'page' && block.parent_table === 'block' && block.format.page_inline_parent_id === block.parent_id
}

/** Number sibling items across bullet and paragraph details. A blank paragraph starts a new list. */
export function nextListOrdinal(previous: number, block: BlockRecord | undefined): number {
  if (!block?.alive || isInlineSubpage(block)) return previous
  return advanceListOrdinal(previous, block.type, block.properties.title)
}

export function advanceListOrdinal(previous: number, type: BlockType, title: RichText | undefined): number {
  if (type === 'bulleted_list') return previous
  if (previous && type === 'text' && richTextToPlainText(title).trim()) return previous
  return type === 'numbered_list' ? previous + 1 : 0
}

const orderedListStyles = ['1', 'a', 'i'] as const

export function orderedListStyle(ancestorCount: number, firstListIsLettered: boolean) {
  return orderedListStyles[(ancestorCount + Number(firstListIsLettered)) % orderedListStyles.length]
}

export function alphabeticOrdinal(ordinal: number): string {
  let label = ''
  for (let n = ordinal; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(97 + (n - 1) % 26) + label
  }
  return label
}

const romanNumerals = [
  [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'],
  [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']
] as const

export function romanOrdinal(ordinal: number): string {
  if (ordinal < 1 || ordinal > 3999) return String(ordinal)
  let label = ''
  for (const [value, numeral] of romanNumerals) {
    label += numeral.repeat(Math.floor(ordinal / value))
    ordinal %= value
    if (!ordinal) break
  }
  return label
}

export function orderedListLabel(ordinal: number, style: ReturnType<typeof orderedListStyle>): string {
  if (style === 'a') return alphabeticOrdinal(ordinal)
  if (style === 'i') return romanOrdinal(ordinal)
  return String(ordinal)
}

export function plainTextToRichText(text: string): RichText {
  if (!text) return []
  return [[text]]
}

export function richTextToPlainText(richText?: RichText | unknown): string {
  if (!Array.isArray(richText)) return ''
  let out = ''
  for (const segment of richText) {
    if (Array.isArray(segment) && typeof segment[0] === 'string') {
      out += segment[0]
    }
  }
  return out
}

export function pageMentionLabel(title: string): string {
  return title.replace(/\s+/gu, ' ').trim() || 'Untitled'
}

export function headingLevel(type: BlockType): number | undefined {
  const index = HEADING_TYPES.findIndex((heading, i) => type === heading || type === TOGGLE_HEADING_TYPES[i])
  if (index >= 0) return index + 1
}

export function toggleHeadingType(type: BlockType): ToggleHeadingType | undefined {
  const index = HEADING_TYPES.findIndex(heading => heading === type)
  if (index >= 0) return TOGGLE_HEADING_TYPES[index]
}

/** Recognize a literal toggle marker in previously imported or pasted text. */
export function literalTogglePrefix(block: BlockRecord): { length: number; type: BlockType } | undefined {
  const type = block.type === 'text' || block.type === 'quote' ? 'toggle' : toggleHeadingType(block.type)
  if (!type) return
  const prefix = /^(?:\\)?>[ \t\u00a0\u3000]+/.exec(richTextToPlainText(block.properties.title))
  if (prefix) return { length: prefix[0].length, type }
}

export function extractMentionedPageIds(richText?: RichText | unknown): string[] {
  if (!Array.isArray(richText)) return []
  const ids = new Set<string>()
  for (const segment of richText) {
    if (!Array.isArray(segment) || !Array.isArray(segment[1])) continue
    for (const deco of segment[1]) {
      if (Array.isArray(deco) && deco[0] === 'p' && typeof deco[1] === 'string') {
        ids.add(deco[1])
      } else if (Array.isArray(deco) && deco[0] === 'a') {
        const link = parseWorkspaceLink(deco[1])
        if (link && !link.blockId) ids.add(link.pageId)
      }
    }
  }
  return [...ids]
}
