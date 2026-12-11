import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, realpathSync,
  rmdirSync, unlinkSync, writeFileSync
} from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { getRowPropertyRawValue, queryDatabaseRows } from '../engine/database-query.js'
import { isFormulaPage } from '../engine/formula-engine.js'
import { simpleTableCell, simpleTableCellColors, simpleTableGrid } from '../engine/simple-table-grid.js'
import type { TopiaEngine } from '../engine/workspace-service.js'
import { headingLevel, isInlineSubpage, nextListOrdinal, pageLinkTarget, richTextToPlainText as plain, type BlockRecord, type RichText, type SimpleTableAlignment } from '../types/block.js'
import type { DatabaseBundle } from '../types/collection.js'
import { isWorkspaceAssetUrl, parseWorkspaceAssetUrl, workspaceAssetUrl } from '../asset-url.js'
import { parseWorkspaceLink, workspaceLink } from '../workspace-link.js'
import { bookmarkBlockUrl } from '../media.js'
import { PAGE_LINK_MARKER, WEB_BOOKMARK_MARKER } from './import-markdown.js'
export { createWorkspaceBackup } from './workspace-backup.js'

function safeName(input: string): string {
  let name = input.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').trim()
  // Stay below common 255-byte component limits even after suffixes.
  let size = 0
  name = Array.from(name).filter(char => (size += Buffer.byteLength(char)) <= 190).join('')
    .replace(/^[.]+|[. ]+$/g, '')
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(name)) name = '_' + name
  return name || 'Untitled'
}

class Names {
  private used = new Set<string>()

  allocate(dir: string, name: string, page = false): string {
    const safe = safeName(name)
    const ext = page ? '' : extname(safe)
    const stem = ext ? safe.slice(0, -ext.length) : safe
    for (let n = 1; ; n++) {
      const candidate = join(dir, stem + (n === 1 ? '' : ' (' + n + ')') + ext)
      const key = candidate.normalize('NFC').toUpperCase()
      // A page can need both a file and a directory of the same stem.
      if (this.used.has(key) || (page && this.used.has(key + '.MD'))) continue
      this.used.add(key)
      if (page) this.used.add(key + '.MD')
      return candidate
    }
  }
}

function isPage(b: BlockRecord): boolean {
  return b.type === 'page' || b.type === 'collection_view_page'
}

function html(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// GFM has no native columns or live references. Keep their identities and
// geometry in the Markdown source while exposing their complete readable body.
function container(type: string, contents: string, attrs: Record<string, string> = {}) {
  const attributes = Object.entries(attrs).map(([name, value]) =>
    ' data-' + name + '="' + html(value).replace(/"/g, '&quot;') + '"'
  ).join('')
  return '<div data-topia="' + type + '"' + attributes + '>\n\n' + contents + '\n\n</div>'
}

function literal(text: string): string {
  return html(text).replace(/[\\`*_[\]~$#!|]/g, '\\$&')
    .replace(/^(\s*)([-+=])(?=\s|$)/gm, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s)/gm, '$1\\$2')
    .replace(/^(-{3,}|={3,})$/gm, '\\$1')
    .replace(/\r\n?|\n/g, '<br>')
}

function fence(value: string, min: number): string {
  let length = min
  for (const run of value.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1)
  return '`'.repeat(length)
}

function destination(url: string): string {
  return url.replace(/[\s\\()<>"|\u0000-\u001f]/gu, c =>
    c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)).replace(/&/g, '&amp;')
}

function table(rows: string[][], alignments: (SimpleTableAlignment | undefined)[] = []): string {
  if (!rows.length) return ''
  const width = rows.reduce((n, r) => Math.max(n, r.length), 1)
  const line = (cells: string[]) => '| ' + Array.from({ length: width }, (_, i) =>
    (cells[i] ?? '').replace(/(\\*)\|/g, (match, slashes: string) => slashes.length % 2 ? match : slashes + '\\|')
      .replace(/\n/g, '<br>')).join(' | ') + ' |'
  const separator = Array.from({ length: width }, (_, i) => {
    switch (alignments[i]) {
      case 'left': return ':---'
      case 'center': return ':---:'
      case 'right': return '---:'
      default: return '---'
    }
  })
  return [line(rows[0]), line(separator), ...rows.slice(1).map(line)].join('\n')
}

class WorkspaceLayout {
  readonly pages = new Map<string, string>()
  readonly assetPaths = new Map<string, string>()
  private bundles = new Map<string, DatabaseBundle | undefined>()
  private blocks = new Map<string, BlockRecord | undefined>()

  constructor(readonly engine: TopiaEngine, readonly wholeWorkspace: boolean) {
    if (!wholeWorkspace) return
    const names = new Names()
    names.allocate('', 'assets')
    const seen = new Set<string>()
    const visit = (id: string, dir: string) => {
      if (seen.has(id)) return
      seen.add(id)
      const b = this.block(id)
      if (!b?.alive) return
      if (isPage(b)) {
        dir = names.allocate(dir, plain(b.properties.title), true)
        this.pages.set(id, dir + '.md')
      }
      const bundle = this.bundle(b)
      if (bundle && bundle.collection.parent_id === id) {
        const rowDir = isPage(b) ? dir : names.allocate(dir, bundle.collection.name)
        for (const row of bundle.rows) visit(row.id, rowDir)
      }
      for (const child of b.content) visit(child, dir)
    }
    const spaces = engine.getSpaces().filter(s => s.alive)
    for (const space of spaces) {
      const dir = spaces.length > 1 ? names.allocate('', space.name) : ''
      for (const id of space.pages) visit(id, dir)
    }
    for (const asset of engine.assets.listAssets()) {
      this.assetPaths.set(asset.id, names.allocate('assets', asset.filename))
    }
  }

  block(id: string) {
    if (!this.blocks.has(id)) this.blocks.set(id, this.engine.getBlock(id))
    return this.blocks.get(id)
  }

  bundle(block: BlockRecord) {
    const id = block.format.collection_id
    if (!id) return undefined
    if (!this.bundles.has(id)) this.bundles.set(id, this.engine.getDatabaseBundle(id))
    return this.bundles.get(id)
  }
}

class PageRenderer {
  private active = new Set<string>()
  private headings: string[] = []
  private toc = '<!--' + randomUUID() + '-->'
  constructor(private layout: WorkspaceLayout, private file: string) {}

  private path(target: string) {
    return relative(dirname(this.file), target).split(sep).map(encodeURIComponent).join('/')
  }

  private url(url: string) {
    const assetId = parseWorkspaceAssetUrl(url)
    if (assetId) {
      if (!this.layout.wholeWorkspace) return destination(workspaceAssetUrl(assetId))
      const path = this.layout.assetPaths.get(assetId)
      if (!path) throw new Error('Unknown local asset: ' + assetId)
      return destination(this.path(path))
    }
    const localPage = parseWorkspaceLink(url)
    if (!localPage) return destination(url)
    const path = !localPage.blockId && this.layout.pages.get(localPage.pageId)
    return destination(path ? this.path(path) : workspaceLink(localPage))
  }

  private pageLink(id: string, label?: string) {
    const file = this.layout.pages.get(id)
    const title = label || literal(plain(this.layout.block(id)?.properties.title) || 'Untitled')
    return '[' + title + '](' + (file ? destination(this.path(file)) : workspaceLink({ pageId: encodeURIComponent(id) })) + ')'
  }

  private rich(value?: RichText, inTable = false): string {
    return (value ?? []).map(([text, marks = []]) => {
      let body = literal(text)
      if (inTable) body = body.replace(/^[ \t]+|[ \t]+$/g, gap => gap.replace(/ /g, '&#32;').replace(/\t/g, '&#9;'))
      let href: string | undefined
      let page: string | undefined
      if (marks.some(([kind]) => kind === 'c')) {
        if (inTable) body = '<code>' + html(text).replace(/[\\|`\r\n]/g, char => '&#' + char.charCodeAt(0) + ';') + '</code>'
        else {
          const ticks = fence(text, 1)
          const pad = /^`|`$|^ .* $/s.test(text) && text.trim() ? ' ' : ''
          body = ticks + pad + text + pad + ticks
        }
      }
      for (const mark of marks) {
        switch (mark[0]) {
          case 'b': body = '**' + body + '**'; break
          case 'i': body = '*' + body + '*'; break
          case 's': body = '~~' + body + '~~'; break
          case '_': body = '<u>' + body + '</u>'; break
          case 'h':
            if (/^[a-z_]+$/i.test(mark[1])) body = '<span data-color="' + mark[1] + '">' + body + '</span>'
            break
          case 'p': page = mark[1]; break
          case 'a': href = mark[1]; break
          case 'e': body = '$' + mark[1] + '$'; break
          case 'd': body = literal([mark[1].start_date, mark[1].start_time, mark[1].end_date, mark[1].end_time, mark[1].time_zone].filter(Boolean).join(' ')); break
        }
      }
      if (page) return this.pageLink(page, body)
      return href ? '[' + body + '](' + this.url(href) + ')' : body
    }).join('')
  }

  private property(value: unknown): string {
    if (isFormulaPage(value)) return this.pageLink(value.id, literal(value.title))
    if (Array.isArray(value)) {
      if (value.every(v => Array.isArray(v) && typeof v[0] === 'string')) return this.rich(value as RichText)
      return value.map(v => this.property(v)).join(', ')
    }
    if (value && typeof value === 'object') {
      if ('start' in value) return [value.start, 'end' in value && value.end].filter(Boolean).map(String).map(literal).join(' → ')
      return literal(JSON.stringify(value))
    }
    if (typeof value === 'string' && isWorkspaceAssetUrl(value)) {
      return '[Attachment](' + this.url(value) + ')'
    }
    return literal(String(value ?? ''))
  }

  private database(bundle: DatabaseBundle, viewIds: string[] = []): string {
    const view = viewIds.map(id => bundle.views.find(v => v.id === id)).find(Boolean) ?? bundle.views[0]
    const schema = bundle.collection.schema
    const columns = view?.type === 'table' ? view.format.properties ?? [] : []
    const propertyIds = new Set([...columns.map(c => c.property), ...Object.keys(schema)])
    const props = Array.from(propertyIds).flatMap(id => Object.hasOwn(schema, id) ? [schema[id]] : [])
    // Preserve the table's ordering in portable exports, including hidden rows and properties.
    const ordered = view?.type === 'table'
      ? queryDatabaseRows(bundle.rows, bundle.collection, { sorts: view.query.sorts }, bundle.relatedRowsById, view.format.table_order, bundle.relatedCollectionsById)
      : bundle.rows
    const rows = ordered.map(row => props.map(prop => {
      if (prop.type === 'title') return this.pageLink(row.id)
      const value = getRowPropertyRawValue(row, prop.id, bundle.collection.schema, bundle.relatedRowsById, undefined, bundle.relatedCollectionsById)
      if (prop.type === 'relation' && Array.isArray(value)) {
        return value.map(id => this.pageLink(String(id))).join(', ')
      }
      if (prop.type === 'url' && typeof value === 'string' && value) {
        return '[' + literal(value) + '](' + this.url(value) + ')'
      }
      return this.property(value)
    }))
    return table([props.map(p => literal(p.name)), ...rows])
  }

  private children(b: BlockRecord): string {
    let ordinal = 0
    return b.content.map(id => {
      ordinal = nextListOrdinal(ordinal, this.layout.block(id))
      return this.render(id, false, ordinal)
    }).filter(Boolean).join('\n\n')
  }

  private render(id: string, root = false, ordinal = 1): string {
    const b = this.layout.block(id)
    if (!b?.alive || this.active.has(id)) return ''
    if (isPage(b) && !root) return isInlineSubpage(b) ? '' : this.pageLink(id)
    this.active.add(id)
    try {
      return this.body(b, ordinal)
    } finally {
      this.active.delete(id)
    }
  }

  private body(b: BlockRecord, ordinal: number): string {
    const props = b.properties
    const title = this.rich(props.title)
    const raw = plain(props.title)
    const children = () => this.children(b)
    let body = title
    switch (b.type) {
      case 'page': return children()
      case 'link_to_page':
        if (pageLinkTarget(props.title)) body = title + ' ' + PAGE_LINK_MARKER
        break
      case 'bookmark': {
        const href = bookmarkBlockUrl(b)
        if (href) body = '[' + literal(raw || new URL(href).hostname) + '](' + this.url(href) + ') ' + WEB_BOOKMARK_MARKER
        break
      }
      case 'collection_view':
      case 'collection_view_page': {
        const bundle = this.layout.bundle(b)
        body = [b.type === 'collection_view' && '## ' + literal(bundle?.collection.name || raw),
          bundle?.collection.description && literal(bundle.collection.description),
          bundle && this.database(bundle, b.format.view_ids)].filter(Boolean).join('\n\n')
        break
      }
      case 'synced_reference': {
        const source = b.format.synced_source_id || ''
        return container('synced_reference', this.render(source), { source })
      }
      case 'synced_block': return container('synced_block', children(), { id: b.id })
      case 'column': return container('column', children(), { ratio: String(b.format.column_ratio ?? '') })
      case 'column_list': return container('column_list', children())
      case 'header': case 'sub_header': case 'sub_sub_header': case 'heading_4': {
        const level = headingLevel(b.type)!
        this.headings.push('  '.repeat(level - 1) + '- ' + title)
        body = '#'.repeat(level) + ' ' + title
        break
      }
      case 'bulleted_list': case 'numbered_list': case 'to_do': {
        const numbered = b.type === 'numbered_list'
        const marker = numbered ? ordinal + '. ' : '- '
        const check = b.type === 'to_do' ? (/^(yes|true|1|x)$/i.test(plain(props.checked)) ? '[x] ' : '[ ] ') : ''
        const nested = children()
        return marker + check + title + (nested ? '\n\n' + nested.replace(/^(.+)$/gm, ' '.repeat(marker.length) + '$1') : '')
      }
      case 'toggle': case 'toggle_header_1': case 'toggle_header_2': case 'toggle_header_3': case 'toggle_header_4': {
        const level = headingLevel(b.type)
        const summary = level ? '<h' + level + '>' + title + '</h' + level + '>' : title
        return (b.format.toggle_collapsed ? '<details>' : '<details open>') + '\n<summary>\n\n' + summary + '\n\n</summary>\n\n' + children() + '\n\n</details>'
      }
      case 'callout': case 'quote': {
        const icon = b.type === 'callout' && b.format.page_icon
        return [(icon ? literal(icon) + ' ' : '') + title, children()].filter(Boolean).join('\n\n').replace(/^/gm, '> ')
      }
      case 'code': {
        const ticks = fence(raw, 3)
        body = ticks + plain(props.language).replace(/[`\r\n]/g, '') + '\n' + raw + '\n' + ticks
        break
      }
      case 'html': {
        const htmlSrc = b.format.display_source || plain(props.source)
        const htmlInline = plain(props.caption)
        const summaryLabel = title ? `HTML · ${title}` : 'HTML'
        if (htmlInline) {
          const ticks = fence(htmlInline, 3)
          body = `<details>\n<summary>${summaryLabel}</summary>\n\n${ticks}html\n${htmlInline}\n${ticks}\n\n</details>`
        } else if (htmlSrc) {
          body = `[${summaryLabel}](${this.url(htmlSrc)})`
        } else {
          body = `<details>\n<summary>${summaryLabel}</summary>\n</details>`
        }
        break
      }
      case 'divider': body = '---'; break
      case 'equation': body = '$$\n' + raw + '\n$$'; break
      case 'image': case 'file': case 'pdf': case 'audio': case 'video': case 'embed': {
        const src = b.format.display_source || plain(props.source) || plain(props.link)
        body = (b.type === 'image' ? '!' : '') + '[' + (title || b.type) + '](' + this.url(src) + ')'
        break
      }
      case 'table': {
        const rows = b.content.map(id => this.layout.block(id)).filter((row): row is BlockRecord => row?.alive === true && row.type === 'table_row')
        const { spans, columns } = simpleTableGrid(b, rows)
        const cells = rows.map(row => columns.map(id => this.rich(simpleTableCell(row, id), true)))
        const headerRow = rows.length > 0 && b.format.table_block_header_row === true
        const metadata: Record<string, string> = {}
        if (b.format.table_block_header_column) {
          metadata['header-column'] = 'true'
          for (const row of cells) if (row[0]) row[0] = '<strong>' + row[0] + '</strong>'
        }
        const widths = b.format.table_block_column_widths as Record<string, unknown> | undefined
        const portableWidths = columns.map(id => typeof widths?.[id] === 'number' && Number.isFinite(widths[id]) && widths[id] > 0 ? widths[id] : null)
        if (portableWidths.some(width => width !== null)) metadata['column-widths'] = JSON.stringify(portableWidths)
        if (b.format.table_block_fit_to_page === true) metadata['fit-width'] = 'true'
        if (spans.length) metadata['cell-merges'] = JSON.stringify(spans.map(({ top, left, bottom, right }) =>
          ({ row: top + 1, column: left + 1, rows: bottom - top + 1, columns: right - left + 1 })))
        const colors = rows.flatMap((row, r) => row.format.table_row_cell_colors ? columns.flatMap((column, c) => {
          const appearance = simpleTableCellColors(row, column)
          return appearance.text || appearance.background ? [{ row: r + 1, column: c + 1, ...appearance }] : []
        }) : [])
        if (colors.length) metadata['cell-colors'] = JSON.stringify(colors)
        // GFM requires a header. An annotated empty header is discarded on import.
        const markdown = table(headerRow ? cells : [columns.map(() => ''), ...cells],
          columns.map(id => b.format.table_block_column_alignments?.[id]))
        if (!headerRow || Object.keys(metadata).length) metadata['header-row'] = String(headerRow)
        return Object.keys(metadata).length ? container('table', markdown, metadata) : markdown
      }
      case 'table_of_contents': return this.toc
    }
    return [body, this.rich(props.caption), children()].filter(Boolean).join('\n\n')
  }

  page(id: string): string {
    const block = this.layout.block(id)
    if (!block?.alive || !isPage(block)) throw new Error('Page not found: ' + id)
    const body = this.render(id, true)
    const cover = block.format.page_cover
    return ['# ' + (this.rich(block.properties.title) || 'Untitled'), cover && '![Cover](' + this.url(cover) + ')', body.replaceAll(this.toc, () => this.headings.join('\n'))]
      .filter(Boolean).join('\n\n') + '\n'
  }
}

export function exportPageToMarkdown(engine: TopiaEngine, pageId: string): string {
  return engine.db.runInTransaction(() => {
    const layout = new WorkspaceLayout(engine, false)
    return new PageRenderer(layout, 'page.md').page(pageId)
  }, 'read')
}

export function exportWorkspaceToDirectory(engine: TopiaEngine, outputDir: string): {
  pagesExported: number; assetsExported: number; outputDir: string
} {
  return engine.db.runInTransaction(() => writeWorkspace(engine, outputDir), 'read')
}

function writeWorkspace(engine: TopiaEngine, outputDir: string) {
  if (!outputDir.trim()) throw new Error('Choose an export directory')
  let root = resolve(outputDir)
  mkdirSync(root, { recursive: true })
  if (!lstatSync(root).isDirectory()) throw new Error('Choose an export directory')
  const assetRoot = realpathSync(engine.assets.assetsDir)
  const resolved = realpathSync(root)
  if (resolved === assetRoot || resolved.startsWith(assetRoot + sep)) throw new Error('Choose a directory outside the asset store')
  const layout = new WorkspaceLayout(engine, true)
  const nested = readdirSync(root).length > 0
  if (nested) root = mkdtempSync(join(root, 'Topia-export-'))
  const directories = new Set([root])
  const created: string[] = []
  function directory(path: string) {
    if (directories.has(path)) return
    directory(dirname(path))
    mkdirSync(path)
    directories.add(path)
  }
  try {
    directory(join(root, 'assets'))
    for (const [id, rel] of layout.assetPaths) {
      const source = engine.resolveAssetFilePath(id)
      if (!source || !realpathSync(source.filePath).startsWith(assetRoot + sep)) {
        throw new Error('Missing or invalid asset: ' + id)
      }
      const file = join(root, rel)
      copyFileSync(source.filePath, file, constants.COPYFILE_EXCL)
      created.push(file)
    }
    for (const [id, rel] of layout.pages) {
      const file = join(root, rel)
      directory(dirname(file))
      const markdown = new PageRenderer(layout, rel).page(id)
      const fd = openSync(file, 'wx')
      created.push(file)
      try {
        writeFileSync(fd, markdown)
      } finally {
        closeSync(fd)
      }
    }
  } catch (error) {
    for (const file of created.reverse()) unlinkSync(file)
    for (const dir of [...directories].reverse()) if (nested || dir !== root) rmdirSync(dir)
    throw error
  }
  return { pagesExported: layout.pages.size, assetsExported: layout.assetPaths.size, outputDir: root }
}
