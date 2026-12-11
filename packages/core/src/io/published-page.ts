import { createHash } from 'node:crypto'
import { groupTableRows } from '../engine/table-groups.js'
import { indexSubItems, layoutSubItems } from '../engine/sub-item-layout.js'
import { parseWorkspaceAssetUrl } from '../asset-url.js'
import { getRowPropertyRawValue, queryDatabaseRows } from '../engine/database-query.js'
import { formatFormulaValue } from '../engine/formula-engine.js'
import { simpleTableCell, simpleTableGrid } from '../engine/simple-table-grid.js'
import type { TopiaEngine } from '../engine/workspace-service.js'
import { bookmarkBlockUrl } from '../media.js'
import { headingLevel, isToggleBlock, nextListOrdinal, richTextToPlainText as plain, type BlockRecord, type RichText } from '../types/block.js'
import { getDatabaseSubItems, getSubItemDisplay, getViewPropertyLayout } from '../types/collection.js'

export interface PublishedNode {
  kind: string
  text?: string
  href?: string
  asset?: string
  color?: string
  view?: string
  language?: string
  alignment?: 'left' | 'center' | 'right'
  rowSpan?: number
  colSpan?: number
  width?: number
  open?: boolean
  children?: PublishedNode[]
}
export interface PublishedPage {
  version: 1
  title: string
  icon?: string
  body: PublishedNode[]
}

function text(value: string): PublishedNode { return { kind: 'text', text: value } }
function element(kind: string, children: PublishedNode[]): PublishedNode { return { kind, children } }
function webUrl(raw: string) {
  try {
    const url = new URL(raw)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* local references stay inert */ }
}

function pageAnchor(id: string) {
  return '#page-' + createHash('sha256').update(id).digest('hex').slice(0,24)
}

function rich(value?: RichText): PublishedNode[] {
  return (value ?? []).map(([label, marks = []]) => {
    let node = text(label)
    for (const mark of marks) {
      if (mark[0] === 'p') node = {kind:'pageMention',href:pageAnchor(mark[1]),text:mark[2] || label}
      if (mark[0] === 'e') node = { kind: 'math', text: mark[1] }
      if (mark[0] === 'd') node = text([mark[1].start_date, mark[1].start_time].filter(Boolean).join(' '))
      if (mark[0] === 'a' && webUrl(mark[1])) node = { kind: 'a', href: webUrl(mark[1]), children: [node] }
      if (['b','i','s','_','c'].includes(mark[0])) node = element(mark[0] === '_' ? 'u' : mark[0] === 'c' ? 'code' : mark[0], [node])
    }
    return node
  })
}

// Only follow ownership edges. A desktop subtree also contains private sync sources.
export function buildPublishedPage(engine: TopiaEngine, pageId: string, selectedViews: Record<string,string> = {}, includeSubpages = true, omitAttachments = false) {
  return engine.db.runInTransaction(() => {
    const page = engine.getBlock(pageId)
    if (!page?.alive || !['page','collection_view_page'].includes(page.type)) throw new Error('Page unavailable')
    const assets = new Map<string, { id: string, mime: string, size: number }>()
    const visited = new Set<string>([pageId])
    let total = 0
    function media(source: string, caption: string): PublishedNode {
      const id = parseWorkspaceAssetUrl(source)
      const asset = id ? engine.getAsset(id) : undefined
      if (!asset) return webUrl(source) ? { kind: 'a', href: webUrl(source), children: [text(caption || 'External media')] } : text(caption || 'Attachment unavailable')
      if (omitAttachments) return text((caption || asset.filename) + ' · 附件未发布')
      if (!/^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/(mpeg|wav|ogg|mp4)|video\/(mp4|webm|quicktime))$/.test(asset.mime_type))
        return text((caption || asset.filename) + ' · Attachment format not published')
      if (asset.size_bytes > 5 * 1024 ** 2) throw new Error('Attachment exceeds 5 MB: ' + asset.filename)
      if (!assets.has(asset.hash)) total += asset.size_bytes
      if (total > 20 * 1024 ** 2) throw new Error('Page exceeds 20 MB')
      assets.set(asset.hash, { id: asset.id, mime: asset.mime_type, size: asset.size_bytes })
      return { kind: asset.mime_type.split('/')[0], asset: asset.hash, text: caption || asset.filename }
    }
    function subpage(block: BlockRecord, depth: number): PublishedNode {
      const body = block.type === 'collection_view_page' ? database(block, depth) : children(block, depth)
      if (block.format.page_cover) body.unshift(media(block.format.page_cover, 'Cover'))
      return {kind:'subpage', text:plain(block.properties.title) || 'Untitled',
        href:pageAnchor(block.id), children:body}
    }
    function database(block: BlockRecord, depth: number): PublishedNode[] {
      const db = block.format.collection_id && engine.getDatabaseBundle(block.format.collection_id, undefined, block.id)
      if (!db || db.collection.parent_id !== block.id) return [text('关联数据库未包含在分享中')]
      const viewId = selectedViews[block.id] || block.format.view_ids?.[0]
      const view = viewId ? db.views.find(v => v.id === viewId) : db.views[0]
      if (!view || view.type === 'form') return [text('表单视图暂不支持网页只读分享，请切换至表格/看板/画廊等数据视图后更新。')]
      const schema = db.collection.schema
      const props = getViewPropertyLayout(schema, view).filter(p => p.visible)
      const candidates = db.rows.filter(r => r.alive && r.parent_id === db.collection.id && !db.collection.template_pages.includes(r.id))
      let rows = queryDatabaseRows(candidates, db.collection, view.query, db.relatedRowsById, view.format.table_order, db.relatedCollectionsById)
      const nested = getSubItemDisplay(view) === 'nested' && getDatabaseSubItems(db.collection)
      const filter = view.format.sub_items_filter
      if (nested && filter && filter !== 'all') {
        const {parents} = indexSubItems(candidates, nested)
        rows = rows.filter(row => parents.has(row.id) === (filter === 'children'))
      }
      const table = (records: BlockRecord[]): PublishedNode => {
        const visible = nested ? layoutSubItems(records, nested, new Set(view!.format.sub_items_collapsed)).rows : records
        const header = element('tr', props.map(p => ({...element('th',[text(schema[p.property].name)]), width:p.width})))
        const result = element('databaseTable', [header, ...visible.map(row => element('tr', props.map(({property}) => {
          const config = schema[property]
          const type = config.type
          if (type === 'title' && includeSubpages && !visited.has(row.id)) {
            visit(row.id, depth)
            return element('td', [subpage(row, depth+1)])
          }
          const raw = row.properties[property]
          if (type === 'title' || (type === 'text' && Array.isArray(raw) && raw.every(Array.isArray))) {
            return element('td',rich(type === 'title' ? row.properties.title : raw as RichText))
          }
          const value = getRowPropertyRawValue(row, property, schema, db.relatedRowsById, undefined, db.relatedCollectionsById)
          if ((type === 'number' || type === 'formula') && typeof value === 'number' && config.number_format === 'percent') {
            const precision = config.number_precision
            const fixed = precision !== undefined && Number.isInteger(precision) && precision >= 0 && precision <= 10
            return element('td',[text(new Intl.NumberFormat(undefined,{style:'percent',minimumFractionDigits:fixed ? precision : 0,
              maximumFractionDigits:fixed ? precision : 1}).format(value))])
          }
          if (type === 'checkbox') return element('td',[{kind:'checkbox',text:value === true ? '已勾选' : '未勾选'}])
          if (type === 'select' || type === 'status' || type === 'multi_select') {
            const options = Array.isArray(value) ? value : [value]
            return element('td',options.filter(v => typeof v === 'string' && v).map(v => ({kind:'tag',text:v,color:config.options?.find(o=>o.value===v)?.color})))
          }
          const label = type === 'relation' || type === 'files' ? '—' : formatFormulaValue(value)
          return element('td', type === 'url' && webUrl(label) ? [{kind:'a',href:webUrl(label),text:label}] : [text(label)])
        })))])
        result.text = db.collection.name || view.name
        result.view = view.type
        return result
      }
      const grouping = view.query.group_by
      if (!grouping || !schema[grouping.property]) return [table(rows)]
      return groupTableRows(grouping, schema[grouping.property], rows, rows, schema)
        .filter(group => group.rows.length && !group.collapsed)
        .map(group => ({kind:'details',open:true,children:[element('summary',[text(group.label)]),table(group.rows)]}))
    }
    function visit(id: string, depth: number) {
      visited.add(id)
      if (depth > 80 || visited.size > 12000) throw new Error('Page is too large to publish')
    }
    function children(parent: BlockRecord, depth: number): PublishedNode[] {
      let ordinal = 0
      return parent.content.flatMap(id => {
        const b = engine.getBlock(id)
        if (!b?.alive || b.parent_id !== parent.id || visited.has(id)) return []
        visit(id, depth)
        ordinal = nextListOrdinal(ordinal, b)
        const title = rich(b.properties.title)
        const raw = plain(b.properties.title)
        if (b.type === 'page' || b.type === 'collection_view_page') return [includeSubpages ? subpage(b, depth+1) : element('p', [text(raw || 'Untitled')])]
        if (b.type === 'synced_reference') return [element('p', [text('Synced content · not published')])]
        if (b.type === 'collection_view') return database(b, depth+1)
        if (b.type === 'link_to_page') return [element('p', title)]
        if (b.type === 'table') {
          const rows = b.content.map(i => engine.getBlock(i)).filter((r): r is BlockRecord => !!r?.alive && r.parent_id === b.id && r.type === 'table_row')
          const grid = simpleTableGrid(b, rows)
          return [element('table', rows.map((r,i) => element('tr', grid.columns.flatMap((column,j) => {
            const span = grid.spanAt(i,j)
            if (span && (i !== span.top || j !== span.left)) return []
            const header = (!i && b.format.table_block_header_row) || (!j && b.format.table_block_header_column)
            return [{...element(header ? 'th' : 'td', rich(simpleTableCell(r,column))),
              width:b.format.table_block_column_widths?.[column],alignment:b.format.table_block_column_alignments?.[column],
              rowSpan:span && span.bottom-span.top+1, colSpan:span && span.right-span.left+1}]
          }))))]
        }
        const nested = children(b, depth + 1)
        const level = headingLevel(b.type)
        if (isToggleBlock(b.type)) return [{ kind: 'details', open: !b.format.toggle_collapsed,
          children: [element('summary', level ? [element('h'+level,title)] : title), ...nested] }]
        let body: PublishedNode
        if (level) body = element('h'+level, title)
        else if (['file','image','audio','video','pdf','embed'].includes(b.type))
          body = media(b.format.display_source || plain(b.properties.source) || plain(b.properties.link), raw)
        else if (b.type === 'equation' || b.type === 'code') body = b.type === 'code'
          ? { kind: 'pre', text: raw, language: plain(b.properties.language) || undefined }
          : { kind: 'displayMath', text: raw }
        else if (b.type === 'divider') body = { kind: 'hr' }
        else if (b.type === 'bookmark') body = { kind: 'a', href: webUrl(bookmarkBlockUrl(b) || ''), children: [text(raw || bookmarkBlockUrl(b) || '')] }
        else if (b.type === 'callout') body = { kind: 'callout', text: b.format.page_icon || undefined, children: title }
        else if (b.type === 'quote') body = element('blockquote', title)
        else if (b.type === 'numbered_list' || b.type === 'bulleted_list' || b.type === 'to_do') {
          const marker = b.type === 'numbered_list' ? ordinal + '. ' : b.type === 'bulleted_list' ? '• ' : /^(yes|true|1|x)$/i.test(plain(b.properties.checked)) ? '☑ ' : '☐ '
          body = element('p', [text(marker), ...title])
        } else if (['column','column_list','synced_block'].includes(b.type)) return nested
        else body = element('p', title)
        return [body, ...(b.properties.caption ? [element('small', rich(b.properties.caption))] : []),
          ...(nested.length ? [element('section',nested)] : [])]
      })
    }
    const icon = page.format.page_icon && !page.format.page_icon.includes('://') ? page.format.page_icon : undefined
    const document: PublishedPage = { version: 1, title: plain(page.properties.title) || 'Untitled',
      ...(icon ? { icon } : {}),
      body: page.type === 'collection_view_page' ? database(page,0) : children(page,0) }
    if (page.format.page_cover) document.body.unshift(media(page.format.page_cover,'Cover'))
    const bytes = Buffer.byteLength(JSON.stringify(document))
    if (bytes > 1024 ** 2 || total + bytes > 20 * 1024 ** 2) throw new Error('Page exceeds publishing size limit')
    return { document, assets: Object.fromEntries(assets) }
  }, 'read')
}
