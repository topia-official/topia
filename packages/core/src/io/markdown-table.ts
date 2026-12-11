import { decodeHTMLStrict } from 'entities'
import { Lexer, type Tokens } from 'marked'
import { isSimpleTableColor } from '../engine/simple-table-grid.js'
import type { TopiaEngine } from '../engine/workspace-service.js'
import type { BlockFormat, ClipboardSimpleTable, RichText, SimpleTableCellColors, SimpleTableRange } from '../types/block.js'
import { inlineMarkdownTokens, markdownLexerOptions, resolvePastedMarkdownLink } from './markdown-inline.js'
import type { TransactionAuthor } from '../types/transaction.js'
import type { ImportedLink } from './import-markdown.js'

type ResolveLink = (href: string) => ImportedLink

interface MarkdownTableStart {
  start: number
  indent: string
  metadata?: Map<string, string>
}

function tableStart(lines: string[], index: number): MarkdownTableStart | undefined {
  let start = index
  const line = lines[index].trim()
  let metadata: Map<string, string> | undefined
  if (/^<div\s+data-(?:topia|localnotion)="table"(?:\s|>)/.test(line) && line.endsWith('>')) {
    metadata = new Map(Array.from(line.matchAll(/\sdata-([a-z-]+)="([^"]*)"/g), match => [match[1], decodeHTMLStrict(match[2])]))
    start++
    while (start < lines.length && !lines[start].trim()) start++
  }
  const header = lines[start], separator = lines[start + 1]
  if (!header?.includes('|') || !separator?.includes('-') || !/^[\t :|\-]+$/.test(separator)) return
  const indent = /^[\t ]*/.exec(header)![0]
  if (!separator.startsWith(indent)) return
  const token = Lexer.lex(header.slice(indent.length) + '\n' + separator.slice(indent.length), markdownLexerOptions)[0]
  if (token?.type === 'table') return { start, indent, metadata }
}

export function startsMarkdownTable(lines: string[], index: number): boolean {
  return Boolean(tableStart(lines, index))
}

export function pastedMarkdownTable(text: string): ClipboardSimpleTable | undefined {
  const source = text.trim()
  if (!source.includes('|') || !startsMarkdownTable(source.split(/\r?\n/), 0)) return
  const tokens = Lexer.lex(source, markdownLexerOptions).filter(token => token.type !== 'space')
  if (tokens.length !== 1 || tokens[0].type !== 'table') return
  const table = tokens[0] as Tokens.Table
  if (table.header.length * (table.rows.length + 1) > 25_000) return
  return {
    columns: table.align.map(alignment => alignment ? { alignment } : {}),
    rows: [table.header, ...table.rows].map(row => row.map(cell => ({
      value: inlineMarkdownTokens(cell.tokens, resolvePastedMarkdownLink)
    }))),
    merges: [], headerRow: true, headerColumn: false, fitWidth: false
  }
}

function jsonArray(value: string | undefined): unknown[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function restoredMerges(values: unknown[], rows: RichText[][], rowIds: string[], columns: string[]): SimpleTableRange[] {
  const merges: SimpleTableRange[] = []
  const occupied = new Set<number>()
  for (const value of values) {
    if (!record(value) || !integer(value.row) || !integer(value.column) || !integer(value.rows) || !integer(value.columns)) continue
    const top = value.row - 1, left = value.column - 1
    const bottom = top + value.rows, right = left + value.columns
    if (bottom > rows.length || right > columns.length || (value.rows === 1 && value.columns === 1)) continue
    const slots: number[] = []
    let valid = true
    for (let r = top; r < bottom && valid; r++) {
      for (let c = left; c < right; c++) {
        const slot = r * columns.length + c
        // An edited Markdown cell must remain visible even if old metadata
        // still describes a span that would cover it.
        if (occupied.has(slot) || ((r !== top || c !== left) && rows[r][c].length)) { valid = false; break }
        slots.push(slot)
      }
    }
    if (!valid) continue
    for (const slot of slots) occupied.add(slot)
    merges.push({ rowIds: rowIds.slice(top, bottom), columnIds: columns.slice(left, right) })
  }
  return merges
}

export function importMarkdownTable(engine: TopiaEngine, parentId: string, lines: string[], index: number,
  resolve: ResolveLink, createBlock: TopiaEngine['createBlock'], author: TransactionAuthor): number | undefined {
  const found = tableStart(lines, index)
  if (!found) return
  const { start, indent, metadata } = found
  let end = start + 2
  while (end < lines.length && lines[end].trim() && lines[end].startsWith(indent)) end++
  const source = lines.slice(start, end).map(line => line.slice(indent.length)).join('\n')
  const token = Lexer.lex(source, markdownLexerOptions)[0] as Tokens.Table
  if (token?.type !== 'table') return
  let next = start + token.raw.replace(/\n+$/, '').split('\n').length
  if (metadata) {
    while (next < lines.length && !lines[next].trim()) next++
    if (lines[next]?.trim() !== '</div>') return
    next++
  }

  const emptyHeader = token.header.every(cell => !cell.text.trim())
  const restoredHeader = metadata?.get('header-row')
  // Early exports wrapped colored or merged tables with a synthetic empty
  // header but did not explicitly record that the header was synthesized.
  const headerRow = !(emptyHeader && metadata && (restoredHeader === undefined || restoredHeader === 'false'))
  const headerColumn = metadata?.get('header-column') === 'true'
  const columns = token.header.map((_, i) => 'col_' + (i + 1))
  const rows = (headerRow ? [token.header, ...token.rows] : token.rows).map(row => row.map((cell, c) => {
    const decorated = headerColumn && c === 0 ? /^<strong>([\s\S]*)<\/strong>$/.exec(cell.text) : undefined
    return inlineMarkdownTokens(decorated ? Lexer.lexInline(decorated[1], markdownLexerOptions) : cell.tokens, resolve)
  }))
  const format: BlockFormat = { table_block_column_order: columns, table_block_header_row: headerRow }
  if (headerColumn) format.table_block_header_column = true
  if (metadata?.get('fit-width') === 'true') format.table_block_fit_to_page = true
  const alignment = token.align.flatMap((value, c) => value ? [[columns[c], value] as const] : [])
  if (alignment.length) format.table_block_column_alignments = Object.fromEntries(alignment)
  const widths = jsonArray(metadata?.get('column-widths')).slice(0, columns.length)
    .flatMap((width, c) => typeof width === 'number' && Number.isFinite(width) && width > 0 ? [[columns[c], width] as const] : [])
  if (widths.length) format.table_block_column_widths = Object.fromEntries(widths)

  const rowColors = new Map<number, Map<string, SimpleTableCellColors>>()
  for (const value of jsonArray(metadata?.get('cell-colors'))) {
    if (!record(value) || !integer(value.row) || value.row > rows.length || !integer(value.column) || value.column > columns.length) continue
    const colors: SimpleTableCellColors = {}
    if (isSimpleTableColor(value.text)) colors.text = value.text
    if (isSimpleTableColor(value.background)) colors.background = value.background
    if (!colors.text && !colors.background) continue
    const current = rowColors.get(value.row - 1) ?? new Map<string, SimpleTableCellColors>()
    current.set(columns[value.column - 1], colors)
    rowColors.set(value.row - 1, current)
  }

  const table = createBlock({ parentId, type: 'table', format })
  const rowIds = rows.map((row, r) => {
    const colors = rowColors.get(r)
    return createBlock({ parentId: table.id, type: 'table_row',
      properties: Object.fromEntries(row.flatMap((cell, c) => cell.length ? [[columns[c], cell]] : [])),
      format: colors ? { table_row_cell_colors: Object.fromEntries(colors) } : undefined }).id
  })
  const merges = restoredMerges(jsonArray(metadata?.get('cell-merges')), rows, rowIds, columns)
  if (merges.length) engine.updateBlockFormat(table.id, { table_block_cell_merges: merges }, author)
  return next
}
