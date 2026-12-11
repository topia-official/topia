import type { BlockRecord } from './block.js'

export type TableName = 'block' | 'collection' | 'collection_view' | 'space' | 'comment'

export type OperationCommand =
  | 'set'
  | 'update'
  | 'listAfter'
  | 'listBefore'
  | 'listRemove'
  | 'delete'

export interface ListPositionArgs {
  id: string
  after?: string
  before?: string
}

export interface Operation {
  table: TableName
  id: string
  path: string[]
  command: OperationCommand
  args?: unknown
}

export type TransactionAuthor = 'user' | 'mcp' | 'import' | 'system'

export interface TransactionInput {
  id?: string
  author?: TransactionAuthor
  label?: string
  operations: Operation[]
  recordUndo?: boolean
}

export interface TransactionRecord {
  id: string
  author: TransactionAuthor
  label: string
  operations: Operation[]
  inverse_operations: Operation[]
  timestamp: number
}

export interface WorkspaceChangeEvent {
  transactionId: string
  author: TransactionAuthor
  label: string
  changed: Record<TableName, string[]>
  timestamp: number
  toggleChange?: { block: BlockRecord; canUndo: boolean; canRedo: boolean }
  blockChange?: { block: BlockRecord; canUndo: boolean; canRedo: boolean }
}
