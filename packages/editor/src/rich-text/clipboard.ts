import { inlineFontFamily, isInlineFont, advanceListOrdinal, orderedListStyle, bookmarkTitleUrl, isValidClipboardParagraphFormat, isValidClipboardSimpleTable, pageLinkTarget, parseWorkspaceLink, pastedMarkdownRichText, richTextToPlainText, workspaceLink, type ClipboardParagraph,
  type ClipboardParagraphFormat, type ClipboardSimpleTable, type RichText, type RichTextDecoration } from '@topia/core/shared'
import { readDateMention } from './date-mention.js'

type Kind = ClipboardParagraph['type']
type Marks = RichTextDecoration[]
type Shape = Omit<ClipboardParagraph, 'title'>

const tags = {
  text: 'p', header: 'h1', sub_header: 'h2', sub_sub_header: 'h3', heading_4: 'h4', quote: 'blockquote',
  bulleted_list: 'li', numbered_list: 'li', to_do: 'li', toggle: 'p', toggle_header_1: 'h1',
  toggle_header_2: 'h2', toggle_header_3: 'h3', toggle_header_4: 'h4', callout: 'aside', link_to_page: 'p', bookmark: 'p'
} as const
const colors: Record<string, string> = {
  gray: '#787774', brown: '#9f6b53', orange: '#d9730d', yellow: '#cb912f', green: '#448361',
  blue: '#337ea9', purple: '#9065b0', pink: '#c14c8a', red: '#d44c47',
  gray_background: '#f1f1ef', brown_background: '#f4eeee', orange_background: '#fbecdd',
  yellow_background: '#fbf3db', green_background: '#edf3ec', blue_background: '#e7f3f8',
  purple_background: '#f4f0f7', pink_background: '#fbe4ec', red_background: '#fdebec'
}

function clipboardFormat(type: Kind, fields: ClipboardParagraphFormat): ClipboardParagraphFormat | undefined {
  const format: ClipboardParagraphFormat = {}
  // Preserve independently valid fields when copying a partially supported block.
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    const field = { [key]: value }
    if (isValidClipboardParagraphFormat(type, field)) Object.assign(format, field)
  }
  return Object.keys(format).length ? format : undefined
}

function safeLink(raw: string | null): string | undefined {
  if (!raw || !/^(https?:\/\/|mailto:|tel:)/i.test(raw) || /[\u0000-\u001f\u007f]/.test(raw)) return
  try { new URL(raw); return raw } catch { return }
}

function markedText(doc: Document, text: string, marks: Marks): Node {
  let content: Node = doc.createDocumentFragment()
  text.split('\n').forEach((line, index) => {
    if (index) {
      const br = doc.createElement('br')
      br.dataset.lnSoft = ''
      content.appendChild(br)
    }
    if (line) content.appendChild(doc.createTextNode(line))
  })
  const mention = marks.some(mark => mark[0] === 'p' || mark[0] === 'm')
  for (const mark of [...marks].reverse()) {
    let el: HTMLElement
    switch (mark[0]) {
      case 'b': el = doc.createElement('strong'); break
      case 'i': el = doc.createElement('em'); break
      case '_': el = doc.createElement('u'); break
      case 's': el = doc.createElement('s'); break
      case 'c': el = doc.createElement('code'); break
      case 'a': {
        const local = parseWorkspaceLink(mark[1])
        if (local) {
          el = doc.createElement('span')
          el.dataset.lnWorkspaceLink = workspaceLink(local)
          break
        }
        const href = safeLink(mark[1])
        if (!href || mention) continue
        el = doc.createElement('a')
        el.setAttribute('href', href)
        break
      }
      case 'p': {
        const href = workspaceLink({ pageId: mark[1] })
        if (!parseWorkspaceLink(href)) continue
        el = doc.createElement('span')
        el.dataset.lnWorkspaceMention = href
        if (mark[2]) el.dataset.lnMentionTitle = mark[2]
        break
      }
      case 'd': {
        el = doc.createElement('time')
        el.dataset.lnDate = JSON.stringify(mark[1])
        el.setAttribute('datetime', mark[1].start_date)
        break
      }
      case 'f': {
        if (!isInlineFont(mark[1])) continue
        el = doc.createElement('span')
        el.dataset.lnFont = mark[1]
        el.style.fontFamily = inlineFontFamily(mark[1])
        break
      }
      case 'h': {
        const name = mark[1]
        if (!Object.hasOwn(colors, name)) continue
        el = doc.createElement('span')
        el.dataset.lnColor = name
        el.style[name.endsWith('_background') ? 'backgroundColor' : 'color'] = colors[name]
        break
      }
      default: continue
    }
    el.append(content)
    content = el
  }
  return content
}

export function isClipboardParagraphType(type: string): type is Kind {
  return Object.hasOwn(tags, type)
}

function tableSpans(table: ClipboardSimpleTable) {
  const slots = new Map<number, ClipboardSimpleTable['merges'][number]>()
  for (const span of table.merges) for (let r = span.top; r <= span.bottom; r++) {
    for (let c = span.left; c <= span.right; c++) slots.set(r * table.columns.length + c, span)
  }
  return (r: number, c: number) => slots.get(r * table.columns.length + c)
}

export function clipboardTableText(table: ClipboardSimpleTable): string {
  const spanAt = tableSpans(table)
  return table.rows.map((row, r) => row.map(({ value }, c) => {
    const span = spanAt(r, c)
    if (span && (span.top !== r || span.left !== c)) return ''
    const text = richTextToPlainText(value)
    return /[\t\r\n"]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
  }).join('\t')).join('\n')
}

function writeTableHTML(doc: Document, element: HTMLTableElement, table: ClipboardSimpleTable) {
  element.dataset.lnTableV1 = JSON.stringify(table)
  const body = element.createTBody()
  const spanAt = tableSpans(table)
  table.rows.forEach((row, r) => {
    const tr = body.insertRow()
    row.forEach(({ value, colors: cellColors }, c) => {
      const span = spanAt(r, c)
      if (span && (span.top !== r || span.left !== c)) return
      const cell = doc.createElement(table.headerRow && r === 0 || table.headerColumn && c === 0 ? 'th' : 'td')
      const { width, alignment } = table.columns[c]
      cell.style.whiteSpace = 'pre-wrap'
      if (width) cell.style.width = `${width}px`
      if (alignment) cell.style.textAlign = alignment
      if (cellColors?.text) cell.style.color = colors[cellColors.text] ?? ''
      if (cellColors?.background) cell.style.backgroundColor = colors[cellColors.background + '_background'] ?? ''
      if (span) {
        cell.rowSpan = span.bottom - r + 1
        cell.colSpan = span.right - c + 1
      }
      for (const [text, marks] of value) cell.append(markedText(doc, text, marks ?? []))
      tr.append(cell)
    })
  })
}

function readTableHTML(element: HTMLTableElement): ClipboardSimpleTable | undefined {
  const raw = element.dataset.lnTableV1
  if (!raw) return
  let table: unknown
  try { table = JSON.parse(raw) } catch { return }
  if (!isValidClipboardSimpleTable(table) || element.rows.length !== table.rows.length) return
  const spanAt = tableSpans(table)
  // Other apps may edit the visible table while keeping its original HTML attributes.
  for (let r = 0; r < table.rows.length; r++) {
    const visible = element.rows[r].cells
    let i = 0
    for (const [c, { value }] of table.rows[r].entries()) {
      const span = spanAt(r, c)
      if (span && (span.top !== r || span.left !== c)) continue
      const cell = visible[i++]
      if (!cell || cell.textContent?.replace(/[\r\n]/g, '') !== richTextToPlainText(value).replace(/[\r\n]/g, '') ||
          cell.rowSpan !== (span ? span.bottom - r + 1 : 1) || cell.colSpan !== (span ? span.right - c + 1 : 1)) return
    }
    if (i !== visible.length) return
  }
  return table
}

function readExternalTable(element: HTMLTableElement, readCell: (cell: HTMLTableCellElement) => RichText): ClipboardSimpleTable | undefined {
  const sourceRows = Array.from(element.rows)
  const rows: ClipboardSimpleTable['rows'] = sourceRows.map(() => [])
  const merges: ClipboardSimpleTable['merges'] = []
  const groupEnds = new Map<Element | null, number>()
  sourceRows.forEach((row, index) => groupEnds.set(row.parentElement, index))
  let width = 0
  for (const [r, row] of sourceRows.entries()) {
    let column = 0
    for (const cell of row.cells) {
      while (rows[r][column]) column++
      const groupEnd = groupEnds.get(row.parentElement)!
      const bottom = cell.rowSpan ? Math.min(groupEnd, r + cell.rowSpan - 1) : groupEnd
      const right = column + cell.colSpan - 1
      width = Math.max(width, right + 1)
      // Spans can make a small HTML fragment expand into a very large grid.
      if (width * rows.length > 25_000) return
      for (let y = r; y <= bottom; y++) {
        for (let x = column; x <= right; x++) {
          if (rows[y][x]) return
          rows[y][x] = { value: [] }
        }
      }
      rows[r][column] = { value: readCell(cell) }
      if (bottom > r || right > column) merges.push({ top: r, bottom, left: column, right })
      column = right + 1
    }
  }
  if (!width) return
  const firstRow = sourceRows[0]
  const headerRow = firstRow.parentElement?.localName === 'thead' ||
    firstRow.cells.length > 0 && Array.from(firstRow.cells).every(cell => cell.localName === 'th')
  const body = headerRow ? sourceRows.slice(1) : sourceRows
  return {
    columns: Array.from({ length: width }, () => ({})),
    rows: rows.map(row => Array.from({ length: width }, (_, column) => row[column] ?? { value: [] })),
    merges, headerRow, headerColumn: body.length > 0 && body.every(row => row.cells[0]?.scope === 'row'),
    fitWidth: false
  }
}

type ListMarker = { ordinal: number; style: ReturnType<typeof orderedListStyle> }

export function clipboardListMarkers(paragraphs: ClipboardParagraph[]): (ListMarker | undefined)[] {
  const levels: (ListMarker & { orderedDepth: number; letteredRoot: boolean })[] = []
  return paragraphs.map(({ type, title, depth = 0, format }) => {
    const previous = levels[depth]
    const parent = levels[depth - 1]
    const ancestorCount = parent?.orderedDepth ?? 0
    const numbered = type === 'numbered_list'
    const letteredRoot = ancestorCount ? parent.letteredRoot : numbered && format?.list_format === 'letters'
    const style = numbered ? orderedListStyle(ancestorCount, letteredRoot) : previous?.style ?? '1'
    const ordinal = advanceListOrdinal(previous?.style === style ? previous.ordinal : 0, type, title)
    levels.length = depth + 1
    levels[depth] = { ordinal, style, orderedDepth: ancestorCount + Number(numbered), letteredRoot }
    return numbered ? { ordinal, style } : undefined
  })
}

function richClipboardHTML(paragraphs: ClipboardParagraph[], markers = clipboardListMarkers(paragraphs)): string {
  const template = document.createElement('template')
  const doc = template.content.ownerDocument
  const items: { depth: number; element: HTMLElement }[] = []
  for (const [index, paragraph] of paragraphs.entries()) {
    const { type, title } = paragraph
    const block = doc.createElement(type === 'table' ? 'table' : tags[type] ?? 'p')
    block.style.whiteSpace = 'pre-wrap'
    const depth = paragraph.depth ?? 0
    if (depth > 0) block.dataset.lnDepth = String(depth)
    block.dataset.lnType = type
    if (paragraph.format) {
      const format = clipboardFormat(type, paragraph.format)
      if (format?.block_color) block.dataset.lnBlockColor = format.block_color
      if (format?.toggle_collapsed !== undefined) block.dataset.lnToggleCollapsed = String(format.toggle_collapsed)
      if (format?.page_icon) block.dataset.lnPageIcon = format.page_icon
      if (format?.list_format) block.dataset.lnListFormat = format.list_format
    }
    while (items.length && items.at(-1)!.depth >= depth) items.pop()
    const parent = items.at(-1)?.element ?? template.content
    if (block.localName === 'li') {
      const marker = markers[index]
      const listTag = marker ? 'ol' : 'ul'
      let list = parent.lastElementChild
      const listType = marker?.style === 'a' || marker?.style === 'i' ? marker.style : null
      if (list?.localName !== listTag || list.getAttribute('type') !== listType ||
          (marker && Number(list.getAttribute('start') ?? 1) + list.childElementCount !== marker.ordinal)) {
        list = doc.createElement(listTag)
        if (marker) {
          list.setAttribute('data-ln-list', '')
          if (marker.ordinal !== 1) list.setAttribute('start', String(marker.ordinal))
        }
        if (listType) list.setAttribute('type', listType)
        parent.appendChild(list)
      }
      list.append(block)
      items.push({ depth, element: block })
      if (type === 'to_do') {
        const check = doc.createElement('input')
        check.type = 'checkbox'
        check.disabled = true
        check.defaultChecked = Boolean(paragraph.checked)
        block.append(check)
      }
    } else {
      parent.appendChild(block)
    }
    if (type === 'table' && paragraph.table) writeTableHTML(doc, block as HTMLTableElement, paragraph.table)
    else for (const [text, marks] of title) block.append(markedText(doc, text, marks ?? []))
  }
  return template.innerHTML
}

export function writeRichClipboard(data: DataTransfer, paragraphs: ClipboardParagraph[],
  plainText?: (paragraph: ClipboardParagraph, ordinal?: number) => string): void {
  const markers = clipboardListMarkers(paragraphs)
  data.setData('text/plain', paragraphs.map((p, i) => plainText ? plainText(p, markers[i]?.ordinal) : richTextToPlainText(p.title)).join('\n'))
  data.setData('text/html', richClipboardHTML(paragraphs, markers))
}

const kindByTag: Record<string, Kind> = {
  h1: 'header', h2: 'sub_header', h3: 'sub_sub_header', h4: 'heading_4',
  h5: 'heading_4', h6: 'heading_4', blockquote: 'quote'
}
const containers = new Set('address article aside blockquote dd details div dl dt figcaption figure footer header h1 h2 h3 h4 h5 h6 li main ol p pre section summary ul'.split(' '))
const ignored = new Set('script style noscript template iframe frame object embed video audio source link meta base head svg math canvas button select textarea'.split(' '))
const mentionSelector = '[data-ln-mention-page], [data-mention-type], .mention, .notion-page-mention, .notion-user-mention'
const checkboxSelector = 'input[type="checkbox"],[role="checkbox"],.checkbox-on,.checkbox-off'

const basicColors: Record<string, string> = {
  '#ff0000': 'red', '#0000ff': 'blue', '#008000': 'green', '#ffff00': 'yellow', '#800080': 'purple',
  '#ffa500': 'orange', '#ffc0cb': 'pink', '#a52a2a': 'brown', '#808080': 'gray'
}

function colorName(css: string, bg: boolean): string | undefined {
  const suffix = bg ? '_background' : ''
  if (Object.hasOwn(colors, css + suffix)) return css + suffix
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(css)
  const hex = rgb ? '#' + rgb.slice(1).map(part => Number(part).toString(16).padStart(2, '0')).join('') : css
  if (Object.hasOwn(basicColors, hex)) return basicColors[hex] + suffix
  return Object.keys(colors).find(name => colors[name] === hex && name.endsWith('_background') === bg)
}

function inlineMarks(el: HTMLElement, inherited: Marks): Marks {
  const marks = inherited.slice()
  const add = (mark: RichTextDecoration) => {
    const index = marks.findIndex(existing => existing[0] === mark[0])
    if (index < 0) marks.push(mark)
    else marks[index] = mark
  }
  const tag = el.localName, css = el.style
  const date = readDateMention(el.dataset.lnDate)
  if (date) add(['d', date])
  if (tag === 'strong' || tag === 'b' && css.fontWeight !== 'normal' || css.fontWeight === 'bold' || Number(css.fontWeight) >= 600) add(['b'])
  if (tag === 'em' || tag === 'i' || css.fontStyle === 'italic') add(['i'])
  const lines = css.textDecoration + ' ' + css.textDecorationLine
  if (tag === 'u' || lines.includes('underline')) add(['_'])
  if (['del', 's', 'strike'].includes(tag) || lines.includes('line-through')) add(['s'])
  if (tag === 'code' || tag === 'pre') add(['c'])
  const hint = el.dataset.lnColor ?? [...el.classList].find(c => c.startsWith('highlight-'))?.slice(10)
  const color = hint && Object.hasOwn(colors, hint) ? hint :
    colorName(css.backgroundColor, true) ?? colorName(css.color, false) ?? (tag === 'mark' ? 'yellow_background' : undefined)
  if (color) add(['h', color])
  if (isInlineFont(el.dataset.lnFont)) add(['f', el.dataset.lnFont])
  const local = parseWorkspaceLink(el.dataset.lnWorkspaceLink)
  if (local) add(['a', workspaceLink(local)])
  const localMention = parseWorkspaceLink(el.dataset.lnWorkspaceMention)
  if (localMention && !localMention.blockId) add(el.dataset.lnMentionTitle
    ? ['p', localMention.pageId, el.dataset.lnMentionTitle] : ['p', localMention.pageId])
  if (el.closest(mentionSelector)) return marks.filter(mark => mark[0] !== 'a')
  const link = tag === 'a' && safeLink(el.getAttribute('href'))
  if (link) add(['a', link])
  return marks
}

function append(title: RichText, text: string, marks: Marks) {
  if (!text) return
  const last = title.at(-1)
  if (last && JSON.stringify(last[1] ?? []) === JSON.stringify(marks)) last[0] += text
  else title.push(marks.length ? [text, marks] : [text])
}

function parseHTML(html: string, interpretMarkdown = false): ClipboardParagraph[] {
  // Template contents belong to an inert document. Never adopt pasted nodes
  // into the live document or use their URL-resolving properties.
  const template = document.createElement('template')
  template.innerHTML = html
  const externalMarkdown = interpretMarkdown && !template.content.querySelector('[data-ln-type]')
  const output: ClipboardParagraph[] = []

  function flow(parent: ParentNode, shape: Shape, inherited: Marks, pre: boolean, force: boolean, level: number) {
    if (level > 200) throw new RangeError('Clipboard nesting limit')
    const before = output.length
    let title: RichText = []
    let space: Marks | undefined
    const flush = (empty = false) => {
      if (title.length || empty) {
        const markdown = externalMarkdown && !pre && title.every(([, marks]) => !marks?.length)
          ? pastedMarkdownRichText(richTextToPlainText(title))
          : undefined
        output.push({ ...shape, title: markdown ?? title })
      }
      title = []
      space = undefined
    }
    function text(value: string, marks: Marks, preserve: boolean) {
      if (!value) return
      for (const part of preserve ? [value] : value.split(/([\t\n\r\f ]+)/)) {
        if (!part) continue
        if (!preserve && /^[\t\n\r\f ]/.test(part)) {
          if (title.length && !title.at(-1)![0].endsWith('\n')) space ??= marks
        } else {
          if (space) append(title, ' ', space)
          space = undefined
          append(title, part, marks)
        }
      }
    }
    function walk(node: Node, marks: Marks, preserve: boolean, nesting: number) {
      if (node.nodeType === 3) { text(node.nodeValue ?? '', marks, preserve); return }
      if (node.nodeType !== 1) return
      if (nesting > 200) throw new RangeError('Clipboard nesting limit')
      const el = node as HTMLElement
      const tag = el.localName
      if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || ignored.has(tag) || el.hidden || el.getAttribute('aria-hidden') === 'true' ||
          el.style.display === 'none' || el.style.visibility === 'hidden') return
      if (el.matches(checkboxSelector) || tag === 'input') return
      if (tag === 'img') { text(el.getAttribute('alt') ?? '', marks, preserve); return }
      if (tag === 'br') {
        if (el.classList.contains('ProseMirror-trailingBreak')) return
        space = undefined
        const filler = !el.hasAttribute('data-ln-soft') && parent === el.parentNode && force &&
          [...parent.childNodes].every(n => n === el || n.nodeType === 3 && !n.nodeValue?.trim())
        if (!filler) append(title, '\n', marks)
        return
      }
      const innerMarks = inlineMarks(el, marks)
      const whiteSpace = preserve || tag === 'pre' || /^(pre|pre-wrap|break-spaces)$/.test(el.style.whiteSpace)
      if (tag === 'table') {
        flush()
        const element = el as HTMLTableElement
        const readCell = (cell: HTMLTableCellElement): RichText => {
          const start = output.length
          const value: RichText = []
          const cellPre = whiteSpace || /^(pre|pre-wrap|break-spaces)$/.test(cell.style.whiteSpace)
          flow(cell, { type: 'text' }, inlineMarks(cell, innerMarks), cellPre, true, nesting + 1)
          output.splice(start).forEach((line, i) => {
            if (i) append(value, '\n', [])
            for (const [str, decorations] of line.title) append(value, str, decorations ?? [])
          })
          return value
        }
        const table = readTableHTML(element) ?? readExternalTable(element, readCell)
        if (table) {
          const depth = /^\d{1,3}$/.test(el.dataset.lnDepth ?? '') ? Number(el.dataset.lnDepth) : shape.depth
          const format = clipboardFormat('table', { block_color: el.dataset.lnBlockColor })
          const plain = clipboardTableText(table)
          output.push({ type: 'table', table, title: plain ? [[plain]] : [], ...(depth && { depth }), ...(format && { format }) })
          return
        }
        for (const row of Array.from(element.rows)) {
          const cells: RichText = []
          Array.from(row.cells).forEach((cell, index) => {
            if (index) append(cells, '\t', [])
            for (const [str, decorations] of readCell(cell)) append(cells, str, decorations ?? [])
          })
          output.push({ ...shape, title: cells })
        }
        return
      }
      if (!containers.has(tag)) {
        for (const child of el.childNodes) walk(child, innerMarks, whiteSpace, nesting + 1)
        return
      }
      const list = tag === 'ul' || tag === 'ol'
      // Web editors often insert layout divs between a list item and its sublist.
      const parentItem = list && !!el.parentElement?.closest('li')
      const depthAttr = el.dataset.lnDepth
      const nested = parentItem || (parent as Element).localName === 'li' && Number(depthAttr) > (shape.depth ?? 0)
      flush(nested && output.length === before && !title.length)
      const depth = depthAttr && /^\d{1,3}$/.test(depthAttr) ? Number(depthAttr) : (shape.depth ?? 0) + (parentItem ? 1 : 0)
      const hint = el.dataset.lnType ?? [...el.classList].find(c => /^notion-[\w]+-block$/.test(c))?.slice(7, -6)
      let type = hint && Object.hasOwn(tags, hint) ? hint as Kind : kindByTag[tag] ?? shape.type
      let checked = shape.checked
      if (tag === 'li' || type === 'to_do' && hint) {
        const check = [...el.querySelectorAll<HTMLElement>(checkboxSelector)].find(c => tag !== 'li' || c.closest('li') === el)
        if (check || type === 'to_do' && hint) {
          type = 'to_do'
          checked = !!check && (check.hasAttribute('checked') || check.getAttribute('aria-checked') === 'true' || check.classList.contains('checkbox-on'))
        } else type = el.parentElement?.localName === 'ol' ? 'numbered_list' : 'bulleted_list'
      }
      const next: Shape = { type, ...(depth ? { depth } : {}), ...(type === 'to_do' ? { checked: !!checked } : {}) }
      const { lnBlockColor, lnToggleCollapsed, lnPageIcon, lnListFormat } = el.dataset
      const collapsed = lnToggleCollapsed === 'true' || lnToggleCollapsed === 'false' ? lnToggleCollapsed === 'true' : undefined
      // A native HTML list style can come from nesting. Only restore a manual
      // alphabetic choice when marked, or when reading external or older HTML.
      const listFormat = lnListFormat === 'letters' || el.parentElement?.matches('ol[type="a"]:not([data-ln-list])')
        ? 'letters' : undefined
      const format = clipboardFormat(type, { list_format: listFormat, block_color: lnBlockColor, toggle_collapsed: collapsed, page_icon: lnPageIcon })
      if (format) next.format = format
      const wrapper = tag === 'div' && !hint && el.children.length > 0 &&
        !el.querySelector('br') && el.textContent?.trim() === ''
      flow(el, next, innerMarks, whiteSpace, !list && !wrapper, nesting + 1)
    }
    for (const child of parent.childNodes) walk(child, inherited, pre, level)
    flush(force && output.length === before)
  }
  flow(template.content, { type: 'text' }, [], false, false, 0)
  // A partial selection can start in a deeply indented list. External depth
  // hints must never create missing parents or invalidate the entire paste.
  let previous = -1
  let previousWasTable = false
  for (const paragraph of output) {
    if (paragraph.type === 'link_to_page' && !pageLinkTarget(paragraph.title)) paragraph.type = 'text'
    if (paragraph.type === 'bookmark' && !bookmarkTitleUrl(paragraph.title)) paragraph.type = 'text'
    const depth = Math.min(paragraph.depth ?? 0, previous + Number(!previousWasTable))
    if (depth) paragraph.depth = depth
    else delete paragraph.depth
    previous = depth
    previousWasTable = paragraph.type === 'table'
  }
  return output
}

/** Check the same HTML path used by OS copy/paste, including its nesting limit. */
export function canRoundTripRichClipboard(paragraphs: ClipboardParagraph[]): boolean {
  try {
    const decoded = parseHTML(richClipboardHTML(paragraphs))
    return decoded.length === paragraphs.length && paragraphs.every((p, index) => {
      const copy = decoded[index]
      if (copy.type !== p.type || (copy.depth ?? 0) !== (p.depth ?? 0) || copy.checked !== p.checked) return false
      if (p.table && JSON.stringify(copy.table) !== JSON.stringify(p.table)) return false
      // Compare every source key, including metadata intentionally omitted by the writer.
      for (const [key, value] of Object.entries(p.format ?? {})) {
        if (!copy.format || !Object.hasOwn(copy.format, key) || Reflect.get(copy.format, key) !== value) return false
      }
      // HTML can coalesce adjacent runs with the same marks.
      const title: RichText = []
      for (const [text, marks] of p.title) {
        if (!text && marks?.length) return false
        append(title, text, marks ?? [])
      }
      return JSON.stringify(title) === JSON.stringify(copy.title)
    })
  } catch (error) {
    if (error instanceof RangeError) return false
    throw error
  }
}

export function readRichClipboard(data: DataTransfer, interpretMarkdown = false): ClipboardParagraph[] | undefined {
  const html = data.getData('text/html')
  if (html) {
    try {
      const paragraphs = parseHTML(html, interpretMarkdown)
      if (paragraphs.length) return paragraphs
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }
  const plain = data.getData('text/plain')
  if (plain) return plain.split(/\r\n|[\r\n\u2029]/).map(line => ({ type: 'text', title: line ? [[line]] : [] }))
}
