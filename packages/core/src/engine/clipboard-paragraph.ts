import { WORKSPACE_ASSET_SCHEMES } from '../asset-url.js'
import { WORKSPACE_LINK_SCHEMES } from '../workspace-link.js'
import { isInlineFont } from '../inline-fonts.js'
import { HEADING_TYPES, TOGGLE_HEADING_TYPES, isToggleBlock, pageLinkTarget, type ClipboardParagraph, type ClipboardParagraphFormat, type ClipboardSimpleTable, type RichText, type RichTextDecoration } from '../types/block.js'
import { isSimpleTableColor, tableRectsIntersect, type SimpleTableRect } from './simple-table-grid.js'
import { bookmarkTitleUrl } from '../media.js'

const paragraphTypes: ReadonlySet<string> = new Set<ClipboardParagraph['type']>([
  'text', ...HEADING_TYPES, 'bulleted_list', 'numbered_list', 'to_do', 'quote',
  'toggle', 'callout', ...TOGGLE_HEADING_TYPES
])
export function isParagraphType(type: string): boolean {
  return paragraphTypes.has(type)
}

export const blockTypeByDigit = ['text', 'header', 'sub_header', 'sub_sub_header', 'to_do',
  'bulleted_list', 'numbered_list', 'toggle', 'code', 'page'] as const

export function isBatchConversionTarget(type: string): boolean {
  return type === 'heading_4' || blockTypeByDigit.some(item => item === type)
}

export function isBatchConversionSource(type: string): boolean {
  return isParagraphType(type) || type === 'code'
}

function objectWithKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return (prototype === Object.prototype || prototype === null) && Object.keys(value).every(key => keys.includes(key))
}

const colors = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']
const blockColors = new Set(colors.flatMap(color => [color, color + '_background']))
const emoji = new RegExp('^\\p{RGI_Emoji}$', 'v')

export function isValidClipboardParagraphFormat(type: ClipboardParagraph['type'], value: unknown): value is ClipboardParagraphFormat {
  if (!objectWithKeys(value, ['block_color', 'toggle_collapsed', 'page_icon', 'list_format'])) return false
  if ('list_format' in value && (type !== 'numbered_list' || value.list_format !== 'letters')) return false
  if ('block_color' in value && (typeof value.block_color !== 'string' || !blockColors.has(value.block_color))) return false
  if ('toggle_collapsed' in value && (!isToggleBlock(type) || typeof value.toggle_collapsed !== 'boolean')) return false
  if ('page_icon' in value) {
    const icon = value.page_icon
    return type === 'callout' && typeof icon === 'string' && (emoji.test(icon) || emoji.test(icon + '\uFE0F'))
  }
  return true
}

export function safeLink(value: string): boolean {
  try {
    const url = new URL(value, 'https://relative.invalid')
    return ['https:', 'http:', 'mailto:', 'tel:', 'notion:',
      ...[...WORKSPACE_LINK_SCHEMES, ...WORKSPACE_ASSET_SCHEMES].map(scheme => scheme + ':')
    ].includes(url.protocol)
  } catch { return false }
}

function validMark(mark: unknown): mark is RichTextDecoration {
  if (!Array.isArray(mark)) return false
  if (mark.length === 1) return ['b', 'i', 's', '_', 'c'].includes(mark[0])
  if (mark.length === 3) return mark[0] === 'p' && typeof mark[1] === 'string' && typeof mark[2] === 'string' && !!mark[2]
  if (mark.length !== 2) return false
  const [type, value] = mark
  if (type === 'd') {
    return objectWithKeys(value, ['type', 'start_date', 'end_date', 'start_time', 'end_time', 'time_zone', 'date_format']) &&
      typeof value.start_date === 'string' && ['date', 'datetime', 'daterange', 'datetimerange'].includes(String(value.type)) &&
      (value.date_format === undefined || value.date_format === 'relative') &&
      Object.values(value).every(item => typeof item === 'string')
  }
  if (typeof value !== 'string') return false
  if (type === 'a') return safeLink(value)
  if (type === 'f') return isInlineFont(value)
  if (type === 'h') return /^[a-zA-Z0-9_-]+$/.test(value)
  return ['p', 'e', 'm'].includes(type)
}

export function isValidRichText(value: unknown): value is RichText {
  return Array.isArray(value) && Array.from(value).every(segment =>
    Array.isArray(segment) && typeof segment[0] === 'string' &&
    (segment.length === 1 || (segment.length === 2 && Array.isArray(segment[1]) && Array.from(segment[1]).every(validMark))))
}

export function isValidClipboardSimpleTable(value: unknown): value is ClipboardSimpleTable {
  if (!objectWithKeys(value, ['columns', 'rows', 'merges', 'headerRow', 'headerColumn', 'fitWidth'])) return false
  const { columns, rows, merges, headerRow, headerColumn, fitWidth } = value
  if (!Array.isArray(columns) || !columns.length || !Array.isArray(rows) || !rows.length || !Array.isArray(merges) ||
      typeof headerRow !== 'boolean' || typeof headerColumn !== 'boolean' || typeof fitWidth !== 'boolean') return false
  for (const column of columns) {
    if (!objectWithKeys(column, ['width', 'alignment']) || (column.width !== undefined &&
        (typeof column.width !== 'number' || !Number.isFinite(column.width) || column.width <= 0)) ||
        (column.alignment !== undefined && (typeof column.alignment !== 'string' || !['left', 'center', 'right'].includes(column.alignment)))) return false
  }
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== columns.length) return false
    for (const cell of row) {
      if (!objectWithKeys(cell, ['value', 'colors']) || !isValidRichText(cell.value)) return false
      if (cell.colors !== undefined && (!objectWithKeys(cell.colors, ['text', 'background']) ||
          Object.values(cell.colors).some(color => !isSimpleTableColor(color)))) return false
    }
  }
  const spans: SimpleTableRect[] = []
  for (const rect of merges) {
    if (!objectWithKeys(rect, ['top', 'bottom', 'left', 'right'])) return false
    const { top, bottom, left, right } = rect
    if (![top, bottom, left, right].every(number => typeof number === 'number' && Number.isSafeInteger(number))) return false
    const span = { top, bottom, left, right } as SimpleTableRect
    if (span.top < 0 || span.left < 0 || span.top > span.bottom || span.left > span.right ||
        span.bottom >= rows.length || span.right >= columns.length || (span.top === span.bottom && span.left === span.right) ||
        spans.some(existing => tableRectsIntersect(existing, span))) return false
    spans.push(span)
  }
  return true
}

export function validateClipboard(input: ClipboardParagraph[]): void {
  if (!Array.isArray(input) || !input.length) throw new Error('Expected one or more clipboard paragraphs')
  let previousDepth = -1
  let previousWasTable = false
  for (const paragraph of input) {
    if (!objectWithKeys(paragraph, ['type', 'title', 'depth', 'checked', 'format', 'table']) ||
        (!paragraphTypes.has(paragraph.type) && !['table', 'link_to_page', 'bookmark'].includes(paragraph.type)) ||
        !Array.isArray(paragraph.title)) throw new Error('Invalid clipboard paragraph')
    const depth = paragraph.depth === undefined ? 0 : paragraph.depth
    if (!Number.isSafeInteger(depth) || depth < 0 || depth > previousDepth + Number(!previousWasTable)) throw new Error('Invalid clipboard paragraph depth')
    previousDepth = depth
    previousWasTable = paragraph.type === 'table'
    if (previousWasTable ? !isValidClipboardSimpleTable(paragraph.table) : paragraph.table !== undefined) {
      throw new Error('Invalid clipboard table')
    }
    if (paragraph.checked !== undefined && (paragraph.type !== 'to_do' || typeof paragraph.checked !== 'boolean')) {
      throw new Error('Invalid clipboard checkbox')
    }
    if (paragraph.format !== undefined && !isValidClipboardParagraphFormat(paragraph.type, paragraph.format)) {
      throw new Error('Invalid clipboard paragraph format')
    }
    if (!isValidRichText(paragraph.title)) throw new Error('Invalid clipboard rich text')
    if (paragraph.type === 'link_to_page' && !pageLinkTarget(paragraph.title)) throw new Error('Invalid clipboard page link')
    if (paragraph.type === 'bookmark' && !bookmarkTitleUrl(paragraph.title)) throw new Error('Invalid clipboard bookmark')
  }
}
