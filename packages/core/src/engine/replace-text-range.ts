import { randomUUID } from 'node:crypto'
import { plainTextToRichText, richTextToPlainText, type BlockProperties, type BlockRecord,
  type BlockType, type ClipboardParagraph, type RichText } from '../types/block.js'
import type { Operation } from '../types/transaction.js'
import { validTextOffset } from './text-offset.js'
import { pasteParagraphs } from './paste-paragraphs.js'
import { sliceRichText } from './rich-text-draft.js'
import { isParagraphType, validateClipboard } from './clipboard-paragraph.js'
import { createClipboardTableBlocks } from './clipboard-table-blocks.js'
import { pastedMarkdownRichText } from '../io/markdown-inline.js'

interface Paragraph {
  type: BlockType
  title: RichText
  checked?: boolean
  format?: ClipboardParagraph['format']
  depth?: number
  table?: ClipboardParagraph['table']
}

export function normalizePaste(input: string | ClipboardParagraph[]): Paragraph[] {
  if (typeof input === 'string') {
    const paragraphs = pasteParagraphs(input)
    return paragraphs.map(({ text, type, checked }) => ({
      title: (paragraphs.length > 1 ? pastedMarkdownRichText(text) : undefined) ?? plainTextToRichText(text),
      type,
      checked
    }))
  }
  validateClipboard(input)
  return input.slice()
}

type ReadBlock = (id: string) => BlockRecord | undefined

// Check document order on the selected branches only. A collapsed subtree or a
// different editor may omit rows, so array adjacency alone isn't authoritative.
function readSelection(ids: string[], get: ReadBlock): BlockRecord[] {
  const selected = new Set(ids)
  if (!Array.isArray(ids) || !ids.length || selected.size !== ids.length) throw new Error('Invalid text selection')
  const branches = new Set<string>()
  let pageId: string | undefined
  const blocks = ids.map(id => {
    const block = get(id)
    if (!block?.alive || block.parent_table !== 'block') throw new Error('Selected block is no longer in the page')
    if (['page', 'collection_view_page', 'collection_view'].includes(block.type)) {
      throw new Error('A text selection cannot remove a page or database')
    }
    let current = block
    while (!branches.has(current.id)) {
      branches.add(current.id)
      if (!current.alive) throw new Error('Selection includes a trashed ancestor')
      if (current.type === 'page' || current.type === 'collection_view_page') {
        if (pageId && current.id !== pageId) throw new Error('Selection spans multiple pages')
        pageId = current.id
        break
      }
      const parent = current.parent_table === 'block' && get(current.parent_id)
      if (!parent) throw new Error('Selection is detached from its page')
      current = parent
    }
    return block
  })
  if (!pageId) throw new Error('Invalid selection ancestry')
  const stack = [pageId]
  let index = 0
  while (stack.length) {
    const id = stack.pop()!
    if (!branches.delete(id)) continue
    if (selected.has(id) && id !== ids[index++]) throw new Error('Selection order changed')
    const children = get(id)!.content
    for (let i = children.length - 1; i >= 0; i--) if (branches.has(children[i])) stack.push(children[i])
  }
  if (index !== ids.length) throw new Error('Selection is detached from its page')
  if (!isParagraphType(blocks[0].type) || !isParagraphType(blocks[blocks.length - 1].type)) {
    throw new Error('Text selection requires editable endpoints')
  }
  return blocks
}

export function planTextReplacement(
  read: ReadBlock, ids: string[], start: number, end: number, paragraphs: Paragraph[], structured: boolean
): { operations: Operation[]; tailId: string } {
  const cache = new Map<string, BlockRecord | undefined>()
  const get: ReadBlock = id => {
    if (!cache.has(id)) cache.set(id, read(id))
    return cache.get(id)
  }
  const blocks = readSelection(ids, get)
  const first = blocks[0], last = blocks[blocks.length - 1]
  const firstTitle = first.properties.title ?? [], lastTitle = last.properties.title ?? []
  if (!validTextOffset(richTextToPlainText(firstTitle), start) || !validTextOffset(richTextToPlainText(lastTitle), end) || (first === last && start > end)) {
    throw new Error('Text changed before selection could be replaced')
  }
  const prefix = sliceRichText(firstTitle, 0, start), suffix = sliceRichText(lastTitle, end)
  const firstCanBecomeStandalone = first.type === 'text' && !first.content.length && Object.keys(first.properties).every(key => key === 'title')
  const standalone = ['table', 'link_to_page', 'bookmark']
  if ((prefix.length && paragraphs[0].type !== 'text') ||
      (standalone.includes(paragraphs[0].type) && !firstCanBecomeStandalone)) {
    paragraphs.unshift({ type: 'text', title: [] })
  }
  // Suffix text and surviving descendants need an editable destination.
  const lastType = paragraphs.at(-1)!.type
  if (standalone.includes(lastType) || lastType === 'divider') paragraphs.push({ type: 'text', title: [] })

  const firstIsWhole = !prefix.length && (paragraphs.length > 1 || !suffix.length)
  const firstFormat = firstIsWhole ? paragraphs[0].format : undefined
  const operations: Operation[] = []
  const created = new Map<string, BlockRecord>()
  const rootSiblings: string[] = []
  const nestedUnderFirst: string[] = []
  const atDepth: string[] = []
  let tailId = first.id
  const now = Date.now()
  for (const [index, paragraph] of paragraphs.entries()) {
    const depth = paragraph.depth ?? 0
    if (paragraph.type === 'table' && paragraph.table) {
      tailId = index === 0 ? first.id : randomUUID()
      const parentId = depth === 0 ? first.parent_id : atDepth[depth - 1]
      const { table, rows } = createClipboardTableBlocks(tailId, parentId, paragraph.table, now, paragraph.format)
      if (index === 0) operations.push({ table: 'block', id: first.id, path: [], command: 'set',
        args: { ...first, type: 'table', content: table.content, properties: table.properties, format: table.format } })
      else {
        created.set(table.id, table)
        if (depth === 0) rootSiblings.push(table.id)
        else if (parentId === first.id) nestedUnderFirst.push(table.id)
        else created.get(parentId)!.content.push(table.id)
      }
      for (const row of rows) created.set(row.id, row)
      atDepth.length = depth + 1
      atDepth[depth] = tailId
      continue
    }
    const properties: BlockProperties = { title: (index === 0 ? prefix : []).concat(paragraph.title,
      index === paragraphs.length - 1 ? suffix : []) }
    const mergesIntoFirst = structured && index === 0 && !firstIsWhole
    if (!mergesIntoFirst && (paragraph.checked !== undefined || (structured && paragraph.type === 'to_do'))) {
      properties.checked = [[paragraph.checked ? 'Yes' : 'No']]
    }
    if (index === 0) {
      if (!mergesIntoFirst && paragraph.type !== first.type && (paragraph.type !== 'text' || (structured && firstIsWhole))) {
        operations.push({ table: 'block', id: first.id, path: ['type'], command: 'set', args: paragraph.type })
      }
      if (firstFormat) {
        const { block_color, toggle_collapsed, page_icon, ...otherFormat } = first.format
        operations.push({ table: 'block', id: first.id, path: ['format'], command: 'set', args: { ...otherFormat, ...firstFormat } })
      }
      operations.push({ table: 'block', id: first.id, path: ['properties'], command: 'update', args: properties })
    } else {
      tailId = randomUUID()
      const parentId = depth === 0 ? first.parent_id : atDepth[depth - 1]
      const block: BlockRecord = { id: tailId, parent_id: parentId, parent_table: 'block', type: paragraph.type,
        properties, format: { ...paragraph.format }, content: [], alive: true, version: 1, created_time: now, last_edited_time: now }
      created.set(tailId, block)
      if (depth === 0) rootSiblings.push(tailId)
      else if (parentId === first.id) nestedUnderFirst.push(tailId)
      else created.get(parentId)!.content.push(tailId)
    }
    atDepth.length = depth + 1
    atDepth[depth] = tailId
  }

  const removed = new Set(ids.slice(1))
  const detached = new Set(removed)
  const survivors: string[] = []
  const affectedParents = new Set(blocks.slice(1).map(block => block.parent_id))
  // Collect the first unselected children in document order, including those
  // under intermediate (e.g. collapsed) blocks, before trashing their parents.
  const promotedAt = new Map<string, string[]>()
  for (const root of blocks.slice(1)) {
    if (removed.has(root.parent_id)) continue
    // When the retained tail is the removed item's own parent, promote its
    // children into that item's slot; later siblings must stay after them.
    const promoteInPlace = root.parent_id === tailId
    const destination = promoteInPlace ? [] : survivors
    const stack = [root]
    while (stack.length) {
      const block = stack.pop()!
      if (removed.has(block.id)) {
        if (block.type === 'table' && block.content.some(id => get(id)?.alive && !removed.has(id))) {
          throw new Error('The selection would detach unselected table rows')
        }
        for (let i = block.content.length - 1; i >= 0; i--) {
          const child = get(block.content[i])
          if (child?.alive && child.parent_table === 'block' && child.parent_id === block.id) stack.push(child)
        }
      } else {
        destination.push(block.id)
        detached.add(block.id)
        affectedParents.add(block.parent_id)
        operations.push({ table: 'block', id: block.id, path: ['parent_id'], command: 'set', args: tailId })
      }
    }
    if (promoteInPlace && destination.length) promotedAt.set(root.id, destination)
  }
  if (rootSiblings.length) affectedParents.add(first.parent_id)
  if (nestedUnderFirst.length) {
    affectedParents.add(first.id)
    if (firstIsWhole && !firstFormat && first.format.toggle_collapsed && (paragraphs[0].type.startsWith('toggle') ||
        (paragraphs[0].type === 'text' && first.type.startsWith('toggle')))) {
      operations.push({ table: 'block', id: first.id, path: ['format', 'toggle_collapsed'], command: 'set', args: false })
    }
  }
  if (survivors.length) {
    const tail = created.get(tailId)
    if (tail) tail.content = tail.content.concat(survivors)
    else affectedParents.add(tailId)
  }
  // One content-list update per existing parent keeps wide pastes and their
  // undo logs linear in the number of siblings.
  for (const block of created.values()) operations.push({ table: 'block', id: block.id, path: [], command: 'set', args: block })
  for (const id of affectedParents) {
    const original = get(id)!.content
    let children = id === tailId && promotedAt.size
      ? original.flatMap(child => promotedAt.get(child) ?? (detached.has(child) ? [] : [child]))
      : original.filter(child => !detached.has(child))
    if (id === first.parent_id && rootSiblings.length) {
      const after = children.indexOf(first.id) + 1
      children = children.slice(0, after).concat(rootSiblings, children.slice(after))
    }
    if (id === first.id) children = nestedUnderFirst.concat(children)
    if (id === tailId) children = children.concat(survivors)
    operations.push({ table: 'block', id, path: ['content'], command: 'set', args: children })
  }
  for (const id of removed) operations.push({ table: 'block', id, path: ['alive'], command: 'set', args: false })
  return { tailId, operations }
}
