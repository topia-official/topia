import {
  HEADING_TYPES, TOGGLE_HEADING_TYPES, plainTextToRichText,
  type BlockRecord, type BlockType, type RichText, type TopiaEngine
} from '@topia/core'
import { createRichTextDraft, isParagraphType, pastedMarkdownRichText } from '@topia/core/shared'
import type { McpToolDefinition } from './tools.js'

const insertTypes = [
  'text', ...HEADING_TYPES, ...TOGGLE_HEADING_TYPES, 'bulleted_list', 'numbered_list',
  'to_do', 'toggle', 'quote', 'callout', 'code', 'equation', 'divider', 'page'
] as const satisfies readonly BlockType[]

const id = { type: 'string', minLength: 1 }
const text = { type: 'string', description: 'Paragraph text supports inline Markdown such as **bold**. Code and equations are literal.' }
const version = { type: 'integer', minimum: 0, description: 'Version at this operation. Guards the parent for insert, or the edited block for update and move.' }
const position = {
  parentId: { ...id, description: 'Destination block. Append a child if neither sibling anchor is supplied.' },
  beforeId: { ...id, description: 'Insert immediately before this child of parentId.' },
  afterId: { ...id, description: 'Insert immediately after this child of parentId.' }
}

function operation(op: string, fields: Record<string, unknown>, required: string[]) {
  return {
    type: 'object',
    properties: { op: { const: op }, expectedVersion: version, ...fields },
    required: ['op', ...required],
    additionalProperties: false,
    ...('parentId' in fields && { not: { required: ['beforeId', 'afterId'] } })
  }
}

const variants = {
  insert: operation('insert', { ...position, type: { enum: insertTypes, default: 'text' }, text }, ['parentId']),
  update: operation('update', { blockId: id, text }, ['blockId', 'text']),
  move: operation('move', { blockId: id, ...position }, ['blockId', 'parentId'])
}

export const editBlocksDefinition: McpToolDefinition = {
  name: 'edit_blocks',
  description: 'Apply insert, update and move operations in order as one undoable edit. Any error rolls back the batch. Returns one block ID per operation in input order.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['operations'],
    properties: { operations: { type: 'array', minItems: 1, items: { oneOf: Object.values(variants) } } }
  }
}

function liveBlock(engine: TopiaEngine, id: unknown): BlockRecord {
  if (typeof id !== 'string' || !id.length) throw new Error('Expected a nonempty block ID')
  const block = engine.getBlock(id)
  if (!block?.alive) throw new Error(`Block not found: ${id}`)
  return block
}

function checkVersion(block: BlockRecord, expected: unknown) {
  if (expected === undefined) return
  if (typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 0) {
    throw new Error('expectedVersion must be a nonnegative integer')
  }
  if (expected !== block.version) {
    throw new Error(`Version conflict for ${block.id}: expected ${expected}, current ${block.version}`)
  }
}

function placement(engine: TopiaEngine, parent: BlockRecord, edit: Record<string, unknown>, movingId?: string) {
  const { beforeId, afterId } = edit
  if (beforeId !== undefined && afterId !== undefined) throw new Error('Specify only one sibling anchor')
  if (beforeId === undefined && afterId === undefined) return {}
  const anchor = liveBlock(engine, beforeId === undefined ? afterId : beforeId)
  if (anchor.id === movingId || anchor.parent_table !== 'block' || anchor.parent_id !== parent.id ||
      !parent.content.includes(anchor.id)) {
    throw new Error('Anchor must be a distinct child of the destination parent')
  }
  return beforeId !== undefined ? { beforeId: anchor.id } : { afterId: anchor.id }
}

export function blockText(type: BlockType, text: string, previous?: RichText): RichText {
  const runs = previous ? createRichTextDraft(previous).update(text) : plainTextToRichText(text)
  if (!isParagraphType(type)) return runs
  return runs.flatMap((run): RichText => {
    const [source, marks] = run
    if (marks?.some(([kind]) => kind === 'c' || kind === 'p' || kind === 'd')) return [run]
    const parsed = pastedMarkdownRichText(source)
    if (!parsed) return [run]
    if (!marks?.length) return parsed
    return parsed.map(([value, added = []]) => [
      value, [...marks.filter(([kind]) => !added.some(([other]) => kind === other)), ...added]
    ])
  })
}

function applyEdit(engine: TopiaEngine, raw: unknown): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Expected an edit operation')
  const edit = raw as Record<string, unknown>
  const op = edit.op
  if (op !== 'insert' && op !== 'update' && op !== 'move') throw new Error('Unknown edit operation')
  for (const key of Object.keys(edit)) {
    if (!Object.hasOwn(variants[op].properties, key)) throw new Error(`Unexpected field for ${op}: ${key}`)
  }

  if (op === 'insert') {
    const parent = liveBlock(engine, edit.parentId)
    checkVersion(parent, edit.expectedVersion)
    const type = edit.type === undefined ? 'text' : edit.type
    const blockType = insertTypes.find(candidate => candidate === type)
    if (!blockType) throw new Error('Unsupported insert block type')
    if (edit.text !== undefined && typeof edit.text !== 'string') throw new Error('Expected string text')
    return engine.createBlock({
      parentId: parent.id, type: blockType,
      properties: edit.text === undefined ? undefined : { title: blockText(blockType, edit.text) },
      ...placement(engine, parent, edit), author: 'mcp'
    }).id
  }

  const block = liveBlock(engine, edit.blockId)
  checkVersion(block, edit.expectedVersion)
  if (op === 'update') {
    if (typeof edit.text !== 'string') throw new Error('Expected string text')
    const previous = block.properties.title ?? []
    const title = blockText(block.type, edit.text, previous)
    if (JSON.stringify(title) !== JSON.stringify(previous)) {
      engine.updateBlockProperties(block.id, { title }, 'mcp')
    }
  } else {
    const parent = liveBlock(engine, edit.parentId)
    const visited = new Set([block.id])
    for (let node = parent; ; node = liveBlock(engine, node.parent_id)) {
      if (visited.has(node.id)) throw new Error('Move would create a cycle')
      visited.add(node.id)
      if (node.parent_table !== 'block') break
    }
    engine.moveBlock({
      blockId: block.id, targetParentTable: 'block', targetParentId: parent.id,
      ...placement(engine, parent, edit, block.id), author: 'mcp'
    })
  }
  return block.id
}

export function editBlocks(engine: TopiaEngine, args: Record<string, unknown>) {
  const { operations } = args
  if (Object.keys(args).some(key => key !== 'operations') || !Array.isArray(operations) || !operations.length) {
    throw new Error('Expected a nonempty operations array')
  }
  return engine.tx.runCommand('mcp', 'Edit blocks', () => ({
    blockIds: operations.map(edit => applyEdit(engine, edit))
  }))
}
