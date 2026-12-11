import { collectHistoryPages, indexHistoryPages, ownerLookup } from './page-history.js'
import { randomUUID } from 'node:crypto'
import type { SqliteDatabase } from '../db/database.js'
import {
  isToggleBlock,
  pageMentionLabel,
  richTextToPlainText,
  type BlockType,
  type BlockRecord
} from '../types/block.js'
import type { CollectionRecord, CollectionViewRecord } from '../types/collection.js'
import type {
  ListPositionArgs,
  Operation,
  TableName,
  TransactionAuthor,
  TransactionInput,
  TransactionRecord,
  WorkspaceChangeEvent
} from '../types/transaction.js'
import type { CommentRecord, SpaceRecord } from '../types/workspace.js'
import type { WorkspaceEventBus } from './event-bus.js'
import { simpleTableSearchDependencies, simpleTableSearchText } from './simple-table-search.js'
import { blockMentionTargets, updatedMentionProperties } from './page-mentions.js'
import { bookmarkBlockUrl } from '../media.js'

type AnyRecord = Record<string, unknown>
type TableSearchLayouts = Map<string, (row: BlockRecord) => string>

type StoredBlock = Omit<BlockRecord, 'content' | 'properties' | 'format' | 'alive'> & {
  content: string
  properties: string
  format: string
  alive: number
}

function decodeBlock(row: StoredBlock): BlockRecord {
  return {
    ...row,
    content: JSON.parse(row.content),
    properties: JSON.parse(row.properties),
    format: JSON.parse(row.format),
    alive: row.alive === 1
  }
}

function ownsPage(type: BlockType | undefined): boolean {
  return type === 'page' || type === 'collection_view_page'
}

const MAX_UNDO_STACK = 200

function deepClone<T>(value: T): T {
  return structuredClone(value)
}

function getAtPath(obj: AnyRecord, path: string[]): { exists: boolean; value: unknown } {
  let curr: unknown = obj
  for (let i = 0; i < path.length; i++) {
    const key = path[i]
    if (curr === null || typeof curr !== 'object' || !(key in (curr as AnyRecord))) {
      return { exists: false, value: undefined }
    }
    curr = (curr as AnyRecord)[key]
  }
  return { exists: true, value: curr }
}

function setAtPath(obj: AnyRecord, path: string[], value: unknown): void {
  if (path.length === 0) {
    throw new Error('setAtPath requires non-empty path')
  }
  let curr: AnyRecord = obj
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]
    const next = curr[key]
    if (next === null || typeof next !== 'object' || Array.isArray(next)) {
      curr[key] = {}
    }
    curr = curr[key] as AnyRecord
  }
  curr[path[path.length - 1]] = value
}

function deleteAtPath(obj: AnyRecord, path: string[]): void {
  if (path.length === 0) return
  let curr: unknown = obj
  for (let i = 0; i < path.length - 1; i++) {
    if (curr === null || typeof curr !== 'object') return
    curr = (curr as AnyRecord)[path[i]]
  }
  if (curr !== null && typeof curr === 'object') {
    delete (curr as AnyRecord)[path[path.length - 1]]
  }
}

export class TransactionEngine {
  private readonly db: SqliteDatabase
  private readonly eventBus: WorkspaceEventBus
  private readonly undoStack: TransactionRecord[] = []
  private readonly redoStack: TransactionRecord[] = []

  private commandCollector?: (input: TransactionInput) => TransactionRecord

  constructor(db: SqliteDatabase, eventBus: WorkspaceEventBus) {
    this.db = db
    this.eventBus = eventBus
  }

  initializeSimpleTableSearch(): void {
    const key = 'simple_table_search_version'
    const current = () => this.db.get<{ value: string }>('SELECT value FROM kv_state WHERE key = ?', key)?.value === '1'
    if (current()) return
    this.db.runInTransaction(() => {
      // Desktop and MCP can open the same workspace at the same time.
      if (current()) return
      this.db.run("DELETE FROM blocks_fts WHERE block_id IN (SELECT id FROM blocks WHERE type = 'table_row')")
      const layouts: TableSearchLayouts = new Map()
      for (const row of this.db.all<StoredBlock>("SELECT * FROM blocks WHERE type = 'table_row' AND alive = 1")) {
        const block = decodeBlock(row)
        const pageId = this.visibleOwningPageId(block)
        if (pageId) this.writeBlockSearchIndex(block, pageId, layouts)
      }
      this.db.run('INSERT OR REPLACE INTO kv_state (key, value, updated_time) VALUES (?, ?, ?)', key, '1', Date.now())
    })
  }

  initializePageMentions(): void {
    const key = 'live_page_mentions_version'
    const current = () => this.db.get('SELECT 1 FROM kv_state WHERE key = ?', key) !== undefined
    if (current()) return
    this.db.runInTransaction(() => {
      if (current()) return
      const readLabel = this.mentionLabelLookup()
      const layouts: TableSearchLayouts = new Map()
      // Older references used the same mark for live titles and written labels.
      const candidates = this.db.all<{ id: string }>(`SELECT id FROM blocks WHERE properties LIKE '%"p"%'`)
      if (candidates.length) this.db.run('DELETE FROM blocks_fts WHERE block_id IN (SELECT value FROM json_each(?))',
        JSON.stringify(candidates.map(({ id }) => id)))
      for (const { id } of candidates) {
        const block = this.readBlockRow(id)!
        const updated = this.refreshMentionBlock(block, readLabel, true)
        this.syncBlockIndexes(id, updated, layouts)
      }
      this.db.run('INSERT INTO kv_state (key, value, updated_time) VALUES (?, ?, ?)', key, '1', Date.now())
    })
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  getRecord<T = AnyRecord>(table: TableName, id: string): T | undefined {
    switch (table) {
      case 'block':
        return this.readBlockRow(id) as T | undefined
      case 'collection':
        return this.readCollectionRow(id) as T | undefined
      case 'collection_view':
        return this.readCollectionViewRow(id) as T | undefined
      case 'space':
        return this.readSpaceRow(id) as T | undefined
      case 'comment':
        return this.readCommentRow(id) as T | undefined
    }
  }

  commit(input: TransactionInput): TransactionRecord {
    if (this.commandCollector) return this.commandCollector(input)
    const txId = input.id ?? randomUUID()
    const author: TransactionAuthor = input.author ?? 'user'
    const label = input.label ?? ''
    const recordUndo = input.recordUndo ?? author !== 'system'
    const now = Date.now()

    const { txRecord, changeEvent, toggleBlock, singleBlock } = this.executeOperations(
      txId,
      author,
      label,
      input.operations,
      now
    )

    this.updateHistory(txRecord, recordUndo)
    this.emitChange(changeEvent, toggleBlock, singleBlock)
    return txRecord
  }

  private updateHistory(record: TransactionRecord, recordUndo: boolean): void {
    if (!recordUndo) {
      const deleted = record.operations.filter(op => !op.path.length && op.command === 'delete')
      this.invalidateHistoryForDeletedIds(new Set(deleted.map(op => op.id)))
      return
    }
    if (!record.operations.length) return
    this.undoStack.push(record)
    if (this.undoStack.length > MAX_UNDO_STACK) this.undoStack.shift()
    this.redoStack.length = 0
  }

  private emitChange(event: WorkspaceChangeEvent, toggleBlock?: BlockRecord, singleBlock?: BlockRecord): void {
    if (toggleBlock) {
      event.toggleChange = { block: toggleBlock, canUndo: this.canUndo, canRedo: this.canRedo }
    } else if (singleBlock) {
      event.blockChange = { block: singleBlock, canUndo: this.canUndo, canRedo: this.canRedo }
    }
    this.eventBus.emit(event)
  }

  /** Execute synchronous importer commands as one durable edit and one notification. */
  runImport<T>(importContent: () => T): T {
    return this.runGrouped('import', 'Import workspace directory', importContent)
  }

  /** Join an enclosing import/command, or acquire a write transaction before reading mutable state. */
  runCommand<T>(author: TransactionAuthor, label: string, execute: () => T): T {
    if (this.commandCollector) return execute()
    return this.runGrouped(author, label, execute)
  }

  runGrouped<T>(author: TransactionAuthor, label: string, execute: () => T, recordUndo = author !== 'system'): T {
    if (this.commandCollector) throw new Error('Nested transaction groups are not supported')
    let result!: T
    const { txRecord, changeEvent, toggleBlock, singleBlock } = this.executeOperations(
      randomUUID(), author, label, [], Date.now(), () => { result = execute() }
    )
    if (txRecord.operations.length) {
      this.updateHistory(txRecord, recordUndo)
      this.emitChange(changeEvent, toggleBlock, singleBlock)
    }
    return result
  }

  undo(): TransactionRecord | undefined {
    const target = this.undoStack.at(-1)
    if (!target) return undefined

    const now = Date.now()
    const undoTxId = randomUUID()
    const { txRecord, changeEvent, toggleBlock, singleBlock } = this.executeOperations(
      undoTxId,
      'user',
      `Undo: ${target.label || target.id}`,
      target.inverse_operations,
      now
    )

    this.undoStack.pop()
    this.redoStack.push(target)
    this.emitChange(changeEvent, toggleBlock, singleBlock)
    return txRecord
  }

  redo(): TransactionRecord | undefined {
    const target = this.redoStack.at(-1)
    if (!target) return undefined

    const now = Date.now()
    const redoTxId = randomUUID()
    const { txRecord, changeEvent, toggleBlock, singleBlock } = this.executeOperations(
      redoTxId,
      'user',
      `Redo: ${target.label || target.id}`,
      target.operations,
      now
    )

    this.redoStack.pop()
    this.undoStack.push(target)
    this.emitChange(changeEvent, toggleBlock, singleBlock)
    return txRecord
  }

  invalidateHistoryForDeletedIds(deletedIds: Set<string>): void {
    if (!deletedIds.size) return
    // Inverses can contain old parent lists or complete record snapshots.
    const referencesDeletedId = (value: unknown): boolean => {
      if (typeof value === 'string') return deletedIds.has(value)
      if (!value || typeof value !== 'object') return false
      return Object.values(value).some(referencesDeletedId)
    }
    for (const stack of [this.undoStack, this.redoStack]) {
      for (let i = stack.length - 1; i >= 0; i--) {
        const record = stack[i]
        if ([...record.operations, ...record.inverse_operations].some((op) =>
          deletedIds.has(op.id) || referencesDeletedId(op.args)
        )) stack.splice(i, 1)
      }
    }
  }

  getRecentTransactions(limit = 50): TransactionRecord[] {
    return this.readTransactions('SELECT * FROM transactions ORDER BY timestamp DESC, rowid DESC LIMIT ?', limit)
  }

  getPageHistory(pageId: string, limit = 50): TransactionRecord[] {
    if (!Number.isFinite(limit) || limit < 1) return []
    return this.readTransactions(
      `SELECT t.* FROM transaction_pages p JOIN transactions t ON t.id = p.transaction_id
       WHERE p.page_id = ? ORDER BY t.timestamp DESC, t.rowid DESC LIMIT ?`, pageId, Math.floor(limit)
    )
  }

  private readTransactions(sql: string, ...params: (string | number)[]): TransactionRecord[] {
    const rows = this.db.all<{
      id: string
      author: TransactionAuthor
      label: string
      operations: string
      inverse_operations: string
      timestamp: number
    }>(sql, ...params)

    return rows.map((row) => ({
      id: row.id,
      author: row.author,
      label: row.label,
      operations: JSON.parse(row.operations) as Operation[],
      inverse_operations: JSON.parse(row.inverse_operations) as Operation[],
      timestamp: row.timestamp
    }))
  }

  private executeOperations(
    txId: string,
    author: TransactionAuthor,
    label: string,
    operations: Operation[],
    now: number,
    groupedCommands?: () => void
  ): { txRecord: TransactionRecord; changeEvent: WorkspaceChangeEvent; toggleBlock?: BlockRecord; singleBlock?: BlockRecord } {
    const inverseOpsReversed: Operation[] = []
    const changedSets: Record<TableName, Set<string>> = {
      block: new Set(),
      collection: new Set(),
      collection_view: new Set(),
      space: new Set(),
      comment: new Set()
    }

    this.db.runInTransaction(() => {
      const historyPages = new Set<string>()
      const originalBlocks = new Map<string, BlockRecord | undefined>()
      // Newly imported records can be replayed from their final snapshots. Keeping
      // every intermediate sibling-list inverse would make the import log quadratic.
      const inserted = new Map<string, Operation>()
      const apply = (ops: Operation[]) => {
        collectHistoryPages(ops, ownerLookup(this.db), historyPages)
        for (const op of ops) {
          if (op.table === 'block' && !originalBlocks.has(op.id)) {
            originalBlocks.set(op.id, this.readBlockRow(op.id))
          }
          const inv = this.applySingleOperation(op, now)
          if (groupedCommands) {
            const key = op.table + ':' + op.id
            if (!inserted.has(key)) {
              if (!changedSets[op.table].has(op.id) && inv?.command === 'delete' && !inv.path.length) {
                const snapshot = { ...op }
                inserted.set(key, snapshot)
                operations.push(snapshot)
              } else {
                operations.push(op)
              }
              if (inv && op.table === 'space' && op.command === 'listAfter' && Array.isArray(inv.args) &&
                  !inv.args.includes((op.args as ListPositionArgs).id)) {
                inverseOpsReversed.push({ ...op, command: 'listRemove', args: { id: (op.args as ListPositionArgs).id } })
              } else if (inv) inverseOpsReversed.push(inv)
            }
          } else if (inv) inverseOpsReversed.push(inv)
          changedSets[op.table].add(op.id)
        }
      }

      if (groupedCommands) {
        this.commandCollector = input => {
          if ((input.author ?? 'user') !== author) throw new Error('Grouped commands must use the same author')
          const start = inverseOpsReversed.length
          apply(input.operations)
          return {
            id: txId, author, label, timestamp: now, operations: input.operations,
            inverse_operations: inverseOpsReversed.slice(start).reverse()
          }
        }
        try {
          groupedCommands()
        } finally {
          this.commandCollector = undefined
        }
        for (const op of inserted.values()) {
          const finalRecord = this.getRecord(op.table, op.id)
          op.command = finalRecord ? 'set' : 'delete'
          op.args = finalRecord
        }
        if (!operations.length) return
      } else {
        apply(operations)
      }

      const reindex = new Set(changedSets.block)
      const cascade = new Set<string>()
      const changedMentionTargets = new Set<string>()
      const validated = new Set<string>()
      for (const [id, previous] of originalBlocks) {
        const block = this.readBlockRow(id)
        if ((ownsPage(block?.type) || ownsPage(previous?.type)) &&
            pageMentionLabel(richTextToPlainText(previous?.properties.title)) !== pageMentionLabel(richTextToPlainText(block?.properties.title))) {
          changedMentionTargets.add(id)
        }
        for (const dependentId of simpleTableSearchDependencies(previous, block, id => this.readBlockRow(id))) reindex.add(dependentId)
        if (block) {
          this.assertNoBlockCycle(block)
          if (block.alive && (!previous?.alive || block.type !== previous.type ||
              block.format.synced_source_id !== previous.format.synced_source_id ||
              JSON.stringify(block.content) !== JSON.stringify(previous.content))) {
            this.assertExpansionAcyclic(id, validated)
          }
        }
        if (previous?.parent_id !== block?.parent_id || previous?.parent_table !== block?.parent_table ||
            previous?.alive !== block?.alive || ownsPage(previous?.type) !== ownsPage(block?.type)) {
          cascade.add(id)
        }
      }
      // Use ownership edges. Mirrors and linked views do not own their sources.
      for (const parentId of cascade) {
        const children = this.db.all<{ id: string }>(
          `SELECT id FROM blocks WHERE parent_table = 'block' AND parent_id = ?
           UNION ALL
           SELECT b.id FROM collections c JOIN blocks b ON b.parent_id = c.id
           WHERE c.parent_id = ? AND b.parent_table = 'collection'`, parentId, parentId
        )
        for (const child of children) cascade.add(child.id)
        reindex.add(parentId)
        if (ownsPage(this.db.get<{ type: BlockType }>('SELECT type FROM blocks WHERE id = ?', parentId)?.type)) changedMentionTargets.add(parentId)
      }
      if (changedMentionTargets.size) {
        const sources = this.db.all<{ source_id: string }>(`SELECT DISTINCT links.source_id FROM json_each(?) AS target
          JOIN block_links AS links ON links.target_id = target.value`, JSON.stringify([...changedMentionTargets]))
        for (const { source_id } of sources) reindex.add(source_id)
      }
      if (reindex.size) {
        this.db.run('DELETE FROM blocks_fts WHERE block_id IN (SELECT value FROM json_each(?))', JSON.stringify([...reindex]))
        const layouts: TableSearchLayouts = new Map()
        const readLabel = this.mentionLabelLookup()
        for (const id of reindex) {
          const block = this.readBlockRow(id)
          const updated = block && this.refreshMentionBlock(block, readLabel)
          if (updated !== block) changedSets.block.add(id)
          this.syncBlockIndexes(id, updated, layouts)
        }
      }

      const inverseOps = [...inverseOpsReversed].reverse()
      this.db.run(
        `INSERT INTO transactions (id, author, label, operations, inverse_operations, timestamp)
         VALUES (?, ?, ?, ?, ?, ?)`,
        txId,
        author,
        label,
        JSON.stringify(operations),
        JSON.stringify(inverseOps),
        now
      )
      collectHistoryPages(operations, ownerLookup(this.db), historyPages)
      indexHistoryPages(this.db, txId, historyPages)
    })

    const inverseOps = [...inverseOpsReversed].reverse()
    const txRecord: TransactionRecord = {
      id: txId,
      author,
      label,
      operations: deepClone(operations),
      inverse_operations: inverseOps,
      timestamp: now
    }

    const changeEvent: WorkspaceChangeEvent = {
      transactionId: txId,
      author,
      label,
      changed: {
        block: [...changedSets.block],
        collection: [...changedSets.collection],
        collection_view: [...changedSets.collection_view],
        space: [...changedSets.space],
        comment: [...changedSets.comment]
      },
      timestamp: now
    }

    const [operation] = operations
    // Undo may remove the property when the toggle originally used the default.
    if (operations.length === 1 && operation.table === 'block' && changedSets.block.size === 1 &&
        operation.path.length === 2 && operation.path[0] === 'format' && operation.path[1] === 'toggle_collapsed' &&
        (operation.command === 'set' || operation.command === 'delete')) {
      const block = this.readBlockRow(operation.id)
      if (block?.alive && isToggleBlock(block.type)) return { txRecord, changeEvent, toggleBlock: block }
    }
    // Single-block property edits (typing in paragraphs, lists, headings, simple table cells)
    // can be patched in-place in O(1) without reloading the full page subtree or sidebar tree.
    if (operations.length >= 1 && changedSets.block.size === 1 &&
        changedSets.collection.size === 0 && changedSets.collection_view.size === 0 &&
        changedSets.space.size === 0 && changedSets.comment.size === 0 &&
        operations.every(op => op.table === 'block' && op.id === operation.id && op.path[0] === 'properties')) {
      const block = this.readBlockRow(operation.id)
      if (block?.alive && block.parent_table === 'block' &&
          !['page', 'collection_view_page', 'collection_view', 'synced_block'].includes(block.type)) {
        return { txRecord, changeEvent, singleBlock: block }
      }
    }
    return { txRecord, changeEvent }
  }

  private applySingleOperation(op: Operation, now: number): Operation | undefined {
    const existing = this.getRecord<AnyRecord>(op.table, op.id)

    // Whole-record operations
    if (op.path.length === 0) {
      if (op.command === 'delete') {
        if (!existing) return undefined
        this.deleteRow(op.table, op.id)
        return {
          table: op.table,
          id: op.id,
          path: [],
          command: 'set',
          args: deepClone(existing)
        }
      }

      if (op.command === 'set') {
        const incoming = deepClone((op.args ?? {}) as AnyRecord)
        incoming.id = op.id
        if (!existing) {
          incoming.version = typeof incoming.version === 'number' ? incoming.version : 1
          incoming.created_time =
            typeof incoming.created_time === 'number' ? incoming.created_time : now
          incoming.last_edited_time =
            typeof incoming.last_edited_time === 'number' ? incoming.last_edited_time : now
          this.writeRow(op.table, incoming)
          return {
            table: op.table,
            id: op.id,
            path: [],
            command: 'delete'
          }
        }
        incoming.version = ((existing.version as number) ?? 0) + 1
        incoming.created_time = (existing.created_time as number) ?? now
        incoming.last_edited_time = now
        this.writeRow(op.table, incoming)
        return {
          table: op.table,
          id: op.id,
          path: [],
          command: 'set',
          args: deepClone(existing)
        }
      }

      if (op.command === 'update') {
        if (!existing) {
          throw new Error(`Cannot update non-existent ${op.table} record: ${op.id}`)
        }
        const patch = (op.args ?? {}) as AnyRecord
        const next: AnyRecord = {
          ...deepClone(existing),
          ...deepClone(patch),
          id: op.id,
          version: ((existing.version as number) ?? 0) + 1,
          last_edited_time: now
        }
        this.writeRow(op.table, next)
        return {
          table: op.table,
          id: op.id,
          path: [],
          command: 'set',
          args: deepClone(existing)
        }
      }

      throw new Error(`Unsupported root command ${op.command} for ${op.table}:${op.id}`)
    }

    // Nested-path operations require existing record
    if (!existing) {
      throw new Error(`Cannot apply ${op.command} at path [${op.path.join('.')}] to missing ${op.table}:${op.id}`)
    }

    const next = deepClone(existing)
    const before = getAtPath(existing, op.path)
    let inverse: Operation

    switch (op.command) {
      case 'set': {
        setAtPath(next, op.path, deepClone(op.args))
        inverse = before.exists
          ? {
              table: op.table,
              id: op.id,
              path: [...op.path],
              command: 'set',
              args: deepClone(before.value)
            }
          : {
              table: op.table,
              id: op.id,
              path: [...op.path],
              command: 'delete'
            }
        break
      }

      case 'delete': {
        deleteAtPath(next, op.path)
        inverse = before.exists
          ? {
              table: op.table,
              id: op.id,
              path: [...op.path],
              command: 'set',
              args: deepClone(before.value)
            }
          : {
              table: op.table,
              id: op.id,
              path: [...op.path],
              command: 'delete'
            }
        break
      }

      case 'update': {
        const baseObj =
          before.exists && before.value && typeof before.value === 'object' && !Array.isArray(before.value)
            ? deepClone(before.value as AnyRecord)
            : {}
        const merged = { ...baseObj, ...deepClone((op.args ?? {}) as AnyRecord) }
        setAtPath(next, op.path, merged)
        inverse = before.exists
          ? {
              table: op.table,
              id: op.id,
              path: [...op.path],
              command: 'set',
              args: deepClone(before.value)
            }
          : {
              table: op.table,
              id: op.id,
              path: [...op.path],
              command: 'delete'
            }
        break
      }

      case 'listAfter':
      case 'listBefore':
      case 'listRemove': {
        const beforeArr = Array.isArray(before.value) ? [...(before.value as string[])] : []
        const listArgs = (op.args ?? {}) as ListPositionArgs
        if (!listArgs.id || typeof listArgs.id !== 'string') {
          throw new Error(`${op.command} requires args.id string`)
        }
        const filtered = beforeArr.filter((item) => item !== listArgs.id)
        let updatedArr: string[]

        if (op.command === 'listRemove') {
          updatedArr = filtered
        } else if (op.command === 'listAfter') {
          if (listArgs.after) {
            const idx = filtered.indexOf(listArgs.after)
            if (idx >= 0) {
              filtered.splice(idx + 1, 0, listArgs.id)
              updatedArr = filtered
            } else {
              updatedArr = [...filtered, listArgs.id]
            }
          } else {
            updatedArr = [...filtered, listArgs.id]
          }
        } else {
          // listBefore
          if (listArgs.before) {
            const idx = filtered.indexOf(listArgs.before)
            if (idx >= 0) {
              filtered.splice(idx, 0, listArgs.id)
              updatedArr = filtered
            } else {
              updatedArr = [listArgs.id, ...filtered]
            }
          } else {
            updatedArr = [listArgs.id, ...filtered]
          }
        }

        setAtPath(next, op.path, updatedArr)
        inverse = {
          table: op.table,
          id: op.id,
          path: [...op.path],
          command: 'set',
          args: beforeArr
        }
        break
      }

      default:
        throw new Error(`Unknown command: ${String(op.command)}`)
    }

    next.version = ((existing.version as number) ?? 0) + 1
    next.last_edited_time = now
    this.writeRow(op.table, next)
    return inverse
  }

  private assertNoBlockCycle(block: BlockRecord): void {
    if (block.content.includes(block.id)) {
      throw new Error(`Cycle detected: block ${block.id} cannot contain itself`)
    }

    // Walk ancestor chain via parent_id
    const visited = new Set<string>([block.id])
    let currentParentId = block.parent_id
    let currentParentTable = block.parent_table

    while (currentParentTable === 'block' && currentParentId) {
      if (visited.has(currentParentId)) {
        throw new Error(`Cycle detected in block parent chain at ${currentParentId}`)
      }
      visited.add(currentParentId)
      const parent = this.readBlockRow(currentParentId)
      if (!parent) break
      currentParentId = parent.parent_id
      currentParentTable = parent.parent_table
    }
  }

  private assertExpansionAcyclic(rootId: string, validated: Set<string>): void {
    const active = new Set<string>()
    const stack = [{ id: rootId, leaving: false }]
    while (stack.length) {
      const { id, leaving } = stack.pop()!
      if (leaving) {
        active.delete(id)
        validated.add(id)
        continue
      }
      if (validated.has(id)) continue
      if (active.has(id)) throw new Error(`Cycle detected in synced block expansion at ${id}`)
      const block = this.readBlockRow(id)
      if (!block?.alive) continue
      active.add(id)
      stack.push({ id, leaving: true })
      for (const childId of block.content) stack.push({ id: childId, leaving: false })
      if (block.type === 'synced_reference' && block.format.synced_source_id) {
        stack.push({ id: block.format.synced_source_id, leaving: false })
      }
    }
  }

  visibleOwningPageId(block: BlockRecord): string | undefined {
    const visited = new Set<string>()
    let pageId: string | undefined
    let current: BlockRecord | undefined = block
    while (current?.alive && !visited.has(current.id)) {
      visited.add(current.id)
      if (ownsPage(current.type)) pageId ??= current.id
      if (current.parent_table === 'space') {
        return this.readSpaceRow(current.parent_id)?.alive ? pageId ?? block.id : undefined
      }
      let parentId: string = current.parent_id
      if (current.parent_table === 'collection') {
        const collection = this.readCollectionRow(parentId)
        if (!collection?.alive) return undefined
        parentId = collection.parent_id
      }
      current = this.readBlockRow(parentId)
    }
    return undefined
  }

  private mentionLabelLookup(): (id: string) => string | undefined {
    const labels = new Map<string, string | undefined>()
    return id => {
      if (!labels.has(id)) {
        const page = this.readBlockRow(id)
        labels.set(id, page?.alive && ownsPage(page.type) && this.visibleOwningPageId(page) === id
          ? pageMentionLabel(richTextToPlainText(page.properties.title)) : undefined)
      }
      return labels.get(id)
    }
  }

  private refreshMentionBlock(block: BlockRecord, readLabel: (id: string) => string | undefined, migrate = false): BlockRecord {
    const patch = updatedMentionProperties(block, readLabel, migrate)
    if (!patch) return block
    const properties = { ...block.properties, ...patch }
    // This is derived text. Keep the source's edit time and let undo recompute it from the restored target.
    this.db.run('UPDATE blocks SET properties = ?, version = version + 1 WHERE id = ?', JSON.stringify(properties), block.id)
    return { ...block, properties, version: block.version + 1 }
  }

  private syncBlockIndexes(blockId: string, block: BlockRecord | undefined, layouts: TableSearchLayouts): void {
    this.db.run('DELETE FROM block_links WHERE source_id = ?', blockId)

    if (!block || !block.alive) return

    const pageId = this.visibleOwningPageId(block)
    if (!pageId) return
    this.writeBlockSearchIndex(block, pageId, layouts)

    for (const targetId of blockMentionTargets(block)) {
      this.db.run(
        'INSERT OR IGNORE INTO block_links (source_id, target_id) VALUES (?, ?)',
        block.id,
        targetId
      )
    }
  }

  private writeBlockSearchIndex(block: BlockRecord, pageId: string, layouts: TableSearchLayouts): void {
    const titleText =
      ownsPage(block.type)
        ? richTextToPlainText(block.properties.title)
        : ''
    const bodyText =
      ownsPage(block.type)
        ? ''
        : block.type === 'table_row' ? simpleTableSearchText(block, id => this.readBlockRow(id), layouts) : [
            richTextToPlainText(block.properties.title),
            block.type === 'bookmark' ? bookmarkBlockUrl(block) : undefined,
            richTextToPlainText(block.properties.caption),
            richTextToPlainText(block.properties.description)
          ]
            .filter(Boolean)
            .join(' ')

    if (titleText || bodyText) {
      this.db.run(
        'INSERT INTO blocks_fts (block_id, page_id, title, body) VALUES (?, ?, ?, ?)',
        block.id,
        pageId,
        titleText,
        bodyText
      )
    }
  }

  private readBlockRow(id: string): BlockRecord | undefined {
    const row = this.db.get<StoredBlock>('SELECT * FROM blocks WHERE id = ?', id)
    return row && decodeBlock(row)
  }

  getLiveBlocks(ids: string[]): BlockRecord[] {
    return this.db.all<StoredBlock>(
      'SELECT b.* FROM json_each(?) ids CROSS JOIN blocks b ON b.id = ids.value WHERE b.alive = 1 ORDER BY ids.key',
      JSON.stringify(ids)
    ).map(decodeBlock)
  }

  getCollectionRows(collectionId: string, includeTrashed = false, includeTemplates = false): BlockRecord[] {
    const templates = includeTemplates ? undefined : new Set(this.readCollectionRow(collectionId)?.template_pages)
    return this.db.all<StoredBlock>(
      `SELECT * FROM blocks WHERE parent_table = 'collection' AND parent_id = ?
       ${includeTrashed ? '' : 'AND alive = 1'} ORDER BY created_time, rowid`, collectionId
    ).filter(row => !templates?.has(row.id)).map(decodeBlock)
  }

  private readCollectionRow(id: string): CollectionRecord | undefined {
    const row = this.db.get<{
      id: string
      parent_id: string
      name: string
      description: string | null
      icon: string | null
      cover: string | null
      schema: string
      template_pages: string
      format: string
      alive: number
      version: number
      created_time: number
      last_edited_time: number
    }>('SELECT * FROM collections WHERE id = ?', id)

    if (!row) return undefined
    return {
      id: row.id,
      parent_id: row.parent_id,
      name: row.name,
      description: row.description ?? undefined,
      icon: row.icon ?? undefined,
      cover: row.cover ?? undefined,
      schema: JSON.parse(row.schema) as CollectionRecord['schema'],
      template_pages: JSON.parse(row.template_pages) as string[],
      format: JSON.parse(row.format) as Record<string, unknown>,
      alive: row.alive === 1,
      version: row.version,
      created_time: row.created_time,
      last_edited_time: row.last_edited_time
    }
  }

  private readCollectionViewRow(id: string): CollectionViewRecord | undefined {
    const row = this.db.get<{
      id: string
      collection_id: string
      name: string
      type: CollectionViewRecord['type']
      query: string
      format: string
      alive: number
      version: number
      created_time: number
      last_edited_time: number
    }>('SELECT * FROM collection_views WHERE id = ?', id)

    if (!row) return undefined
    return {
      id: row.id,
      collection_id: row.collection_id,
      name: row.name,
      type: row.type,
      query: JSON.parse(row.query) as CollectionViewRecord['query'],
      format: JSON.parse(row.format) as CollectionViewRecord['format'],
      alive: row.alive === 1,
      version: row.version,
      created_time: row.created_time,
      last_edited_time: row.last_edited_time
    }
  }

  private readSpaceRow(id: string): SpaceRecord | undefined {
    const row = this.db.get<{
      id: string
      name: string
      icon: string | null
      pages: string
      alive: number
      version: number
      created_time: number
      last_edited_time: number
    }>('SELECT * FROM spaces WHERE id = ?', id)

    if (!row) return undefined
    return {
      id: row.id,
      name: row.name,
      icon: row.icon ?? undefined,
      pages: JSON.parse(row.pages) as string[],
      alive: row.alive === 1,
      version: row.version,
      created_time: row.created_time,
      last_edited_time: row.last_edited_time
    }
  }

  private readCommentRow(id: string): CommentRecord | undefined {
    const row = this.db.get<{
      id: string
      block_id: string
      parent_comment_id: string | null
      text: string
      resolved: number
      alive: number
      version: number
      created_time: number
      last_edited_time: number
    }>('SELECT * FROM comments WHERE id = ?', id)

    if (!row) return undefined
    return {
      id: row.id,
      block_id: row.block_id,
      parent_comment_id: row.parent_comment_id ?? undefined,
      text: row.text,
      resolved: row.resolved === 1,
      alive: row.alive === 1,
      version: row.version,
      created_time: row.created_time,
      last_edited_time: row.last_edited_time
    }
  }

  private writeRow(table: TableName, record: AnyRecord): void {
    switch (table) {
      case 'block': {
        const b = record as unknown as BlockRecord
        this.db.run(
          `INSERT INTO blocks (id, type, parent_id, parent_table, content, properties, format, alive, version, created_time, last_edited_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type = excluded.type,
             parent_id = excluded.parent_id,
             parent_table = excluded.parent_table,
             content = excluded.content,
             properties = excluded.properties,
             format = excluded.format,
             alive = excluded.alive,
             version = excluded.version,
             last_edited_time = excluded.last_edited_time`,
          b.id,
          b.type,
          b.parent_id,
          b.parent_table,
          JSON.stringify(b.content ?? []),
          JSON.stringify(b.properties ?? {}),
          JSON.stringify(b.format ?? {}),
          b.alive === false ? 0 : 1,
          b.version ?? 1,
          b.created_time ?? Date.now(),
          b.last_edited_time ?? Date.now()
        )
        return
      }

      case 'collection': {
        const c = record as unknown as CollectionRecord
        this.db.run(
          `INSERT INTO collections (id, parent_id, name, description, icon, cover, schema, template_pages, format, alive, version, created_time, last_edited_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             parent_id = excluded.parent_id,
             name = excluded.name,
             description = excluded.description,
             icon = excluded.icon,
             cover = excluded.cover,
             schema = excluded.schema,
             template_pages = excluded.template_pages,
             format = excluded.format,
             alive = excluded.alive,
             version = excluded.version,
             last_edited_time = excluded.last_edited_time`,
          c.id,
          c.parent_id,
          c.name ?? '',
          c.description ?? null,
          c.icon ?? null,
          c.cover ?? null,
          JSON.stringify(c.schema ?? {}),
          JSON.stringify(c.template_pages ?? []),
          JSON.stringify(c.format ?? {}),
          c.alive === false ? 0 : 1,
          c.version ?? 1,
          c.created_time ?? Date.now(),
          c.last_edited_time ?? Date.now()
        )
        return
      }

      case 'collection_view': {
        const v = record as unknown as CollectionViewRecord
        this.db.run(
          `INSERT INTO collection_views (id, collection_id, name, type, query, format, alive, version, created_time, last_edited_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             collection_id = excluded.collection_id,
             name = excluded.name,
             type = excluded.type,
             query = excluded.query,
             format = excluded.format,
             alive = excluded.alive,
             version = excluded.version,
             last_edited_time = excluded.last_edited_time`,
          v.id,
          v.collection_id,
          v.name ?? 'Default view',
          v.type ?? 'table',
          JSON.stringify(v.query ?? {}),
          JSON.stringify(v.format ?? {}),
          v.alive === false ? 0 : 1,
          v.version ?? 1,
          v.created_time ?? Date.now(),
          v.last_edited_time ?? Date.now()
        )
        return
      }

      case 'space': {
        const s = record as unknown as SpaceRecord
        this.db.run(
          `INSERT INTO spaces (id, name, icon, pages, alive, version, created_time, last_edited_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             icon = excluded.icon,
             pages = excluded.pages,
             alive = excluded.alive,
             version = excluded.version,
             last_edited_time = excluded.last_edited_time`,
          s.id,
          s.name ?? 'Workspace',
          s.icon ?? null,
          JSON.stringify(s.pages ?? []),
          s.alive === false ? 0 : 1,
          s.version ?? 1,
          s.created_time ?? Date.now(),
          s.last_edited_time ?? Date.now()
        )
        return
      }

      case 'comment': {
        const cm = record as unknown as CommentRecord
        this.db.run(
          `INSERT INTO comments (id, block_id, parent_comment_id, text, resolved, alive, version, created_time, last_edited_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             block_id = excluded.block_id,
             parent_comment_id = excluded.parent_comment_id,
             text = excluded.text,
             resolved = excluded.resolved,
             alive = excluded.alive,
             version = excluded.version,
             last_edited_time = excluded.last_edited_time`,
          cm.id,
          cm.block_id,
          cm.parent_comment_id ?? null,
          cm.text ?? '',
          cm.resolved ? 1 : 0,
          cm.alive === false ? 0 : 1,
          cm.version ?? 1,
          cm.created_time ?? Date.now(),
          cm.last_edited_time ?? Date.now()
        )
        return
      }
    }
  }

  private deleteRow(table: TableName, id: string): void {
    const sqlMap: Record<TableName, string> = {
      block: 'DELETE FROM blocks WHERE id = ?',
      collection: 'DELETE FROM collections WHERE id = ?',
      collection_view: 'DELETE FROM collection_views WHERE id = ?',
      space: 'DELETE FROM spaces WHERE id = ?',
      comment: 'DELETE FROM comments WHERE id = ?'
    }
    this.db.run(sqlMap[table], id)
  }
}
