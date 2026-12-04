import { extractMentionedPageIds, type BlockProperties, type BlockRecord, type RichText, type RichTextDecoration } from '../types/block.js'
import { validTextOffset } from './text-offset.js'

type Mention = Extract<RichTextDecoration, ['p', ...unknown[]]>
type ReadLabel = (id: string) => string | undefined

function mentionFields(block: BlockRecord): string[] {
  const fields = ['title', 'caption', 'description']
  if (block.type === 'table_row') fields.push(...Object.keys(block.properties).filter(key => key.startsWith('col_')))
  return fields
}

function legacyTableCells(block: BlockRecord): unknown[] | undefined {
  if (block.type === 'table_row' && Array.isArray(block.properties.cells)) return block.properties.cells
}

export function blockMentionTargets(block: BlockRecord): string[] {
  const fields = mentionFields(block).map(field => block.properties[field])
  return [...new Set([...fields, ...(legacyTableCells(block) ?? [])].flatMap(extractMentionedPageIds))]
}

function mentionAt(part: RichText[number] | undefined): Mention | undefined {
  if (typeof part?.[0] !== 'string' || !Array.isArray(part[1])) return
  const marks = part[1].filter((mark): mark is Mention => Array.isArray(mark) && mark[0] === 'p' && typeof mark[1] === 'string')
  if (marks.length === 1 && (marks[0][2] === undefined || typeof marks[0][2] === 'string')) return marks[0]
}

function refreshText(value: unknown, readLabel: ReadLabel, migrate: boolean): RichText | undefined {
  if (!Array.isArray(value)) return
  const input = value as RichText
  const output: RichText = []
  let changed = false
  let start = 0
  while (start < input.length) {
    const mention = mentionAt(input[start])
    if (!mention || (!migrate && !mention[2])) {
      output.push(input[start++])
      continue
    }
    const sameMention = (candidate?: Mention) => candidate && candidate[1] === mention[1] && candidate[2] === mention[2]
    let end = start + 1
    while (sameMention(mentionAt(input[end]))) end++
    const group = input.slice(start, end)
    start = end
    const text = group.map(part => part[0]).join('')
    const label = readLabel(mention[1])
    const snapshot = mention[2] ?? label
    const count = snapshot ? text.length / snapshot.length : 0
    // Fragments copied from a selection and deliberately written link labels keep their text.
    if (!label || !snapshot || mention[2] === label || count < 1 || !Number.isInteger(count) ||
        text !== snapshot.repeat(count) || (!mention[2] && count !== 1)) {
      output.push(...group)
      continue
    }
    changed = true
    const replacement = label.repeat(count)
    let offset = 0
    group.forEach(([oldText, marks], index) => {
      let endOffset = index === group.length - 1 ? replacement.length : Math.min(replacement.length, offset + oldText.length)
      if (!validTextOffset(replacement, endOffset)) endOffset++
      if (endOffset > offset) output.push([replacement.slice(offset, endOffset), marks!.map(mark =>
        mark[0] === 'p' ? ['p', mention[1], label] : mark)])
      offset = endOffset
    })
  }
  return changed ? output : undefined
}

export function updatedMentionProperties(block: BlockRecord, readLabel: ReadLabel, migrate = false): BlockProperties | undefined {
  let patch: BlockProperties | undefined
  for (const field of mentionFields(block)) {
    // A page's title supplies the label. Resolving references within it can produce cycles.
    if (field === 'title' && (block.type === 'page' || block.type === 'collection_view_page')) continue
    const text = refreshText(block.properties[field], readLabel, migrate)
    if (text) (patch ??= {})[field] = text
  }
  const cells = legacyTableCells(block)
  if (cells) {
    const values = cells.map(value => refreshText(value, readLabel, migrate) ?? value)
    if (values.some((value, index) => value !== cells[index])) (patch ??= {}).cells = values
  }
  return patch
}
