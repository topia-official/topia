import { bookmarkBlockUrl, bookmarkTitleUrl, richTextToPlainText, type BlockRecord, type BlockSubtree, type ClipboardParagraph, type RichText } from '@topia/core/shared'
import { canRoundTripRichClipboard, isClipboardParagraphType, writeRichClipboard } from './clipboard.js'
import { captureSimpleTable } from './simple-table-clipboard.js'

const opaqueTypes = new Set(['collection_view', 'collection_view_page', 'synced_reference'])
const containers = new Set(['column', 'column_list', 'table', 'synced_block'])

type LiveTitle = (id: string) => RichText | undefined
type LiveRow = (id: string) => BlockRecord | undefined

type SelectedParagraph = ClipboardParagraph & { plainText?: string }

const markdownPrefixes: Partial<Record<ClipboardParagraph['type'], string>> = {
  header: '# ', sub_header: '## ', sub_sub_header: '### ', heading_4: '#### ',
  toggle_header_1: '# ', toggle_header_2: '## ', toggle_header_3: '### ', toggle_header_4: '#### ',
  bulleted_list: '- ', quote: '> '
}

function wholeBlockPlainText() {
  const indents = [0]
  return (paragraph: SelectedParagraph, ordinal?: number): string => {
    const depth = paragraph.depth ?? 0
    const indent = indents[depth]
    const prefix = ordinal !== undefined ? ordinal + '. ' : paragraph.type === 'to_do'
      ? (paragraph.checked ? '- [x] ' : '- [ ] ')
      : markdownPrefixes[paragraph.type] ?? ''
    const listIndent = ordinal !== undefined ? prefix.length :
      paragraph.type === 'bulleted_list' || paragraph.type === 'to_do' ? 2 : 0
    indents[depth + 1] = indent + (listIndent || 2)
    const continuation = ' '.repeat(indent + listIndent)
    const text = paragraph.plainText ?? richTextToPlainText(paragraph.title)
    return ' '.repeat(indent) + prefix + text.replace(/\r\n|[\r\n\u2029]/g, lineBreak => lineBreak + continuation)
  }
}

function hasEncodableProperties(block: BlockRecord): boolean {
  const isTask = block.type === 'to_do'
  if (Object.keys(block.properties).some(key => key !== 'title' && !(isTask && key === 'checked'))) return false
  const checked = block.properties.checked
  if (checked === undefined) return true
  return checked.length === 1 && checked[0].length === 1 && ['Yes', 'No'].includes(checked[0][0])
}

function tableRowText(row: BlockRecord, table: BlockRecord): string {
  const legacy = Array.isArray(row.properties.cells) ? row.properties.cells : []
  const order = table.format.table_block_column_order
  const columns = Array.isArray(order) ? order : legacy.map((_, index) => 'col_' + (index + 1))
  return columns.map(column => {
    const cell = row.properties[column] ?? (/^col_\d+$/.test(column) ? legacy[Number(column.slice(4)) - 1] : undefined)
    return typeof cell === 'string' ? cell : richTextToPlainText(cell)
  }).join('\t')
}

function collectSelection(ids: ReadonlySet<string>, subtree: BlockSubtree, liveTitle: LiveTitle, liveRow?: LiveRow) {
  const paragraphs: SelectedParagraph[] = []
  const seen = new Set([subtree.root.id])
  let found = 0
  let complete = true
  // Only content edges establish selection membership. The record map can also
  // contain child page bodies and records loaded to render a synced reference.
  const pending: { id: string; parent: BlockRecord; included: boolean; depth: number }[] = []
  function children(parent: BlockRecord, included: boolean, depth: number) {
    for (let i = parent.content.length - 1; i >= 0; i--) {
      pending.push({ id: parent.content[i], parent, included, depth })
    }
  }
  if (ids.size && subtree.root.alive && !opaqueTypes.has(subtree.root.type)) children(subtree.root, false, 0)
  while (pending.length) {
    const { id, parent, included, depth } = pending.pop()!
    const block = subtree.blocks[id]
    const selected = ids.has(id)
    const copy = included || selected
    if (!block?.alive || block.id !== id || block.parent_table !== 'block' || block.parent_id !== parent.id || seen.has(id)) {
      if (copy) complete = false
      continue
    }
    seen.add(id)
    if (selected) found++
    const { type, properties } = block
    let childDepth = depth
    if (copy) {
      const title = liveTitle(id) ?? properties.title ?? []
      if (type === 'table') {
        const rows = block.content.flatMap(rowId => {
          const row = subtree.blocks[rowId]
          return row?.alive && row.type === 'table_row' && row.parent_table === 'block' && row.parent_id === id ? [liveRow?.(rowId) ?? row] : []
        })
        const captured = captureSimpleTable(block, rows, depth)
        if (captured) {
          for (const row of rows) {
            if (seen.has(row.id)) complete = false
            seen.add(row.id)
            if (ids.has(row.id)) found++
            liveTitle(row.id)
          }
          paragraphs.push(captured.block)
          complete &&= captured.complete
          continue
        }
      }
      if (isClipboardParagraphType(type)) {
        const p: ClipboardParagraph = { type, title, depth }
        if (Object.keys(block.format).length) p.format = block.format
        if (type === 'to_do') p.checked = richTextToPlainText(properties.checked) === 'Yes'
        if (type === 'bookmark') {
          const href = bookmarkBlockUrl(block)
          if (!bookmarkTitleUrl(title)) {
            // Legacy cards may store their URL separately from the title.
            if (href) p.title = [[richTextToPlainText(title) || new URL(href).hostname, [['a', href]]]]
            else p.type = 'text'
            complete = false
          }
          paragraphs.push({ ...p, plainText: href })
        } else paragraphs.push(p)
        childDepth++
        if (!hasEncodableProperties(block)) complete = false
      } else {
        complete = false
        if (!containers.has(type) || !block.content.length) {
          const caption = properties.caption ?? []
          const fallback = type === 'table_row' ? tableRowText(block, parent) :
            type === 'divider' ? '---' : '[' + type.replaceAll('_', ' ') + ']'
          paragraphs.push({ type: 'text', depth, ...(type === 'divider' && { plainText: '---' }), title: richTextToPlainText(title) ? title :
            richTextToPlainText(caption) ? caption : [[fallback]] })
          childDepth++
        }
      }
    }
    if (type !== 'page' && !opaqueTypes.has(type)) children(block, copy, childDepth)
  }
  return { paragraphs, complete: complete && found === ids.size && paragraphs.length > 0 }
}

/** Write reachable selected blocks and their owned descendants in document order. */
export function writeSelectedBlockClipboard(data: DataTransfer, ids: ReadonlySet<string>, subtree: BlockSubtree, liveTitle: LiveTitle, liveRow?: LiveRow): boolean {
  const { paragraphs } = collectSelection(ids, subtree, liveTitle, liveRow)
  if (!paragraphs.length) return false
  writeRichClipboard(data, paragraphs, wholeBlockPlainText())
  return true
}

/** Use the same snapshot and live titles as the write before deleting any selected roots. */
export function canCutSelectedBlocksLosslessly(ids: ReadonlySet<string>, subtree: BlockSubtree, liveTitle: LiveTitle, liveRow?: LiveRow): boolean {
  // A mounted editor can already have projected away an imported mark (e.g.
  // a date mention). Check decorated stored titles as well when using a draft.
  const storedTitles: ClipboardParagraph[] = []
  const { paragraphs, complete } = collectSelection(ids, subtree, id => {
    const draft = liveTitle(id)
    const saved = subtree.blocks[id].properties.title
    if (draft && draft !== saved && saved?.some(([, marks]) => marks?.length)) {
      storedTitles.push({ type: 'text', title: saved })
    }
    return draft
  }, liveRow)
  return complete && canRoundTripRichClipboard(paragraphs) &&
    (!storedTitles.length || canRoundTripRichClipboard(storedTitles))
}
