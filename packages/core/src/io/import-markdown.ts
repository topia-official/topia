import type { CreateBlockInput, TopiaEngine } from '../engine/workspace-service.js'
import { markdownRichText } from './markdown-inline.js'
import type { TransactionAuthor } from '../types/transaction.js'
import { decodeHTMLStrict } from 'entities'
import { HEADING_TYPES, TOGGLE_HEADING_TYPES, pageMentionLabel, plainTextToRichText, richTextToPlainText, type BlockType } from '../types/block.js'
import { audioMimeType, pdfMimeType, videoMimeType, webBookmarkUrl } from '../media.js'
import { importMarkdownTable, startsMarkdownTable } from './markdown-table.js'

export type ImportedLink =
  | { kind: 'page' | 'url'; value: string }
  | { kind: 'asset'; value: string; mimeType?: string; filename?: string }
  | { kind: 'missing'; value: string }

type ResolveLink = (href: string) => ImportedLink

export const PAGE_LINK_MARKER = '<!-- topia:link_to_page -->'
export const WEB_BOOKMARK_MARKER = '<!-- topia:bookmark -->'

const indentation = (line: string) => line.match(/^[ \t]*/)![0].replace(/\t/g, '    ').length
const divider = /^(?:-{3,}|\*{3,}|_{3,})$/
const detailsStart = /^<details(?:\s+[^>]*)?>/i
const detailsEnd = /^<\/details>\s*$/i

function detailsSummary(lines: string[], row: number) {
  const opening = lines[row].trim().match(detailsStart)
  if (!opening) return
  let index = row
  let text = lines[index].trim().slice(opening[0].length).trim()
  while (!text && index + 1 < lines.length) text = lines[++index].trim()
  if (!/^<summary>/i.test(text)) return
  text = text.replace(/^<summary>/i, '')
  while (!/<\/summary>/i.test(text) && index + 1 < lines.length) {
    const line = lines[++index].trim()
    if (detailsStart.test(line) || detailsEnd.test(line)) return
    text += '\n' + line
  }
  const closing = /<\/summary>/i.exec(text)
  if (!closing) return
  const summary = text.slice(0, closing.index).trim()
  const heading = /^<h([1-4])>([\s\S]*)<\/h\1>$/i.exec(summary)
  const type: BlockType = heading ? TOGGLE_HEADING_TYPES[Number(heading[1]) - 1] : 'toggle'
  return { end: index + 1, type, title: heading?.[2] ?? summary, collapsed: !/\sopen(?:\s|=|>)/i.test(opening[0]) }
}

// Exported links often use percent-encoded filenames. Also accept
// angle-bracket destinations and one level of balanced parentheses.
const linkPattern = /(!?)\[((?:\\[^\n]|[^\\\]\n])*)\]\(\s*(?:<([^>\n]+)>|((?:[^()\n]|\([^()\n]*\))+?))\s*\)/g

export function importPageBody(engine: TopiaEngine, pageId: string, input: string, resolveLink: ResolveLink,
  { title, rowFields, author = 'import' }: { title?: string; rowFields?: Set<string>; author?: TransactionAuthor } = {}) {
  const created: { id: string }[] = []
  const createBlock = (input: CreateBlockInput) => {
    const block = engine.createBlock({ ...input, author })
    created.push({ id: block.id })
    return block
  }
  const lines = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd().split('\n')
  type Nesting = { indent: number; id: string }[]
  let lists: Nesting = []
  const details: { id: string; surroundingLists: Nesting }[] = []
  const placedChildren = new Set<string>()
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  if (title !== undefined && lines[i]?.trim() === '# ' + title) i++
  while (i < lines.length && !lines[i].trim()) i++
  // Some exports repeat row properties immediately below the row's title.
  if (rowFields) {
    while (i < lines.length && rowFields.has(lines[i].split(/:\s/, 1)[0]) && /:\s/.test(lines[i])) i++
  }

  while (i < lines.length) {
    const line = lines[i++]
    const body = line.trim()
    if (!body) continue
    if (detailsEnd.test(body) && details.length) {
      lists = details.pop()!.surroundingLists
      continue
    }
    const indent = indentation(line)
    while (lists.length && lists[lists.length - 1].indent >= indent) lists.pop()
    const parentId = lists.at(-1)?.id ?? details.at(-1)?.id ?? pageId
    const create = (type: BlockType, text: string, props = {}) =>
      createBlock({ parentId, type, properties: { title: markdownRichText(text, resolveLink), ...props } })
    const toggle = detailsStart.test(body) ? detailsSummary(lines, i - 1) : undefined
    if (toggle) {
      const block = createBlock({ parentId, type: toggle.type,
        properties: { title: markdownRichText(toggle.title, resolveLink) },
        format: { toggle_collapsed: toggle.collapsed } })
      details.push({ id: block.id, surroundingLists: lists })
      lists = []
      i = toggle.end
      continue
    }
    const fence = body.match(/^(\x60{3,}|~{3,})(.*)$/)
    if (fence) {
      const code = []
      const end = new RegExp('^' + fence[1][0] + '{' + fence[1].length + ',}$')
      while (i < lines.length && !end.test(lines[i].trim())) {
        const codeLine = lines[i++]
        const leadingSpaces = codeLine.match(/^ */)![0].length
        code.push(codeLine.slice(Math.min(indent, leadingSpaces)))
      }
      if (i < lines.length) i++
      createBlock({ parentId, type: 'code', title: code.join('\n'),
        properties: { language: plainTextToRichText(fence[2].trim() || 'plain text') } })
      continue
    }
    if (body.startsWith('$$')) {
      const math = [body.slice(2)]
      while (i < lines.length && !math.at(-1)!.trimEnd().endsWith('$$')) math.push(lines[i++])
      createBlock({ parentId, type: 'equation', title: math.join('\n').trim().replace(/\$\$$/, '').trim() })
      continue
    }
    const afterTable = importMarkdownTable(engine, parentId, lines, i - 1, resolveLink, createBlock, author)
    if (afterTable !== undefined) { i = afterTable; continue }
    if (divider.test(body)) { create('divider', ''); continue }
    const heading = body.match(/^(#{1,4})\s+(.+)$/)
    if (heading) { create(HEADING_TYPES[heading[1].length - 1], heading[2]); continue }
    const list = body.match(/^([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s*)?(.*)$/)
    if (list) {
      const type = list[2] !== undefined ? 'to_do' : /^\d/.test(list[1]) ? 'numbered_list' : 'bulleted_list'
      const block = create(type, list[3], type === 'to_do' ? { checked: [[list[2].toLowerCase() === 'x' ? 'Yes' : 'No']] } : {})
      lists.push({ indent, id: block.id })
      continue
    }
    const toggleMarker = /^(?:\\)?>[ \t\u00a0\u3000]+(.+)$/.exec(body)
    if (toggleMarker) {
      let following = i
      while (following < lines.length && !lines[following].trim()) following++
      const hasIndentedBody = following < lines.length && indentation(lines[following]) > indent &&
        !lines[following].trimStart().startsWith('>')
      if (hasIndentedBody) {
        const block = create('toggle', toggleMarker[1])
        lists.push({ indent, id: block.id })
        continue
      }
    }
    if (body.startsWith('>')) {
      const quote = [body.replace(/^>\s?/, '')]
      while (i < lines.length && lines[i].trimStart().startsWith('>')) quote.push(lines[i++].trimStart().replace(/^>\s?/, ''))
      create('quote', quote.join('\n'))
      continue
    }
    const marker = /<!-- (?:topia|localnotion):(link_to_page|bookmark) -->$/.exec(body)
    const pageReference = marker?.[1] === 'link_to_page'
    const bookmark = marker?.[1] === 'bookmark'
    const linkBody = marker ? body.slice(0, marker.index).trimEnd() : body
    const single = [...linkBody.matchAll(linkPattern)][0]
    if (single && single[0] === linkBody) {
      const rawHref = single[3] ?? single[4]
      const target = resolveLink(bookmark ? decodeHTMLStrict(rawHref) : rawHref)
      const href = bookmark && !single[1] && target.kind === 'url' ? webBookmarkUrl(target.value) : undefined
      if (href) {
        const label = decodeHTMLStrict(single[2].replace(/\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/g, '$1')) || new URL(href).hostname
        createBlock({ parentId, type: 'bookmark',
          properties: { title: [[label, [['a', href]]]] } })
        continue
      }
      if (pageReference && !single[1] && target.kind === 'page') {
        const label = pageMentionLabel(richTextToPlainText(engine.getBlock(target.value)?.properties.title))
        createBlock({ parentId, type: 'link_to_page',
          properties: { title: [[label, [['p', target.value, label]]]] } })
        continue
      }
      if (author === 'import' && !marker && target.kind === 'page' && !placedChildren.has(target.value) && engine.getBlock(target.value)?.parent_id === parentId) {
        engine.moveBlock({ author, blockId: target.value, targetParentId: parentId, targetParentTable: 'block' })
        placedChildren.add(target.value)
        continue
      }
      if (target.kind === 'asset' || (single[1] && target.kind === 'url' && /^https?:/i.test(target.value))) {
        const filename = target.kind === 'asset' ? target.filename ?? rawHref : target.value
        const mime = target.kind === 'asset' ? target.mimeType : undefined
        const type = pdfMimeType(filename, mime) ? 'pdf' : audioMimeType(filename, mime) ? 'audio' :
          videoMimeType(filename, mime) ? 'video' : single[1] ? 'image' : 'file'
        createBlock({ parentId, type, title: single[2],
          properties: { source: plainTextToRichText(target.value), caption: plainTextToRichText(single[2]) },
          format: { display_source: target.value } })
        continue
      }
    }
    const paragraph = [linkBody]
    while (i < lines.length && lines[i].trim() && !/^\s*(?:#{1,4}\s|[-*+]\s|\d+[.)]\s|>|\x60{3}|~{3}|\$\$|!\[|\[.*\]\()/.test(lines[i]) &&
        !divider.test(lines[i].trim()) && !detailsStart.test(lines[i].trim()) && !detailsEnd.test(lines[i].trim()) && !startsMarkdownTable(lines, i)) paragraph.push(lines[i++].trim())
    create('text', paragraph.join('\n'))
  }
  return created
}
