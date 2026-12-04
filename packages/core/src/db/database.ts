import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'

export class SqliteDatabase {
  readonly db: DatabaseSync
  readonly dbPath: string
  private txDepth = 0
  private readonly rollbackActions: Array<() => void> = []

  constructor(dbPath: string) {
    this.dbPath = dbPath
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true })
    }
    this.db = new DatabaseSync(dbPath)
    this.configurePragmas()
  }

  private configurePragmas(): void {
    this.db.exec('PRAGMA foreign_keys = ON;')
    this.db.exec('PRAGMA busy_timeout = 5000;')
    if (this.dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;')
      this.db.exec('PRAGMA synchronous = NORMAL;')
    }
  }

  exec(sql: string): void {
    this.db.exec(sql)
  }

  prepare(sql: string): StatementSync {
    return this.db.prepare(sql)
  }

  get<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T | undefined {
    const row = this.db.prepare(sql).get(...params)
    return row as T | undefined
  }

  all<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T[] {
    const rows = this.db.prepare(sql).all(...params)
    return rows as T[]
  }

  run(sql: string, ...params: SQLInputValue[]): { changes: number | bigint; lastInsertRowid: number | bigint } {
    return this.db.prepare(sql).run(...params)
  }

  /** Undo external writes together with the savepoint that introduced them. */
  onRollback(action: () => void): void {
    if (!this.txDepth) throw new Error('Rollback actions require an active transaction')
    this.rollbackActions.push(action)
  }

  runInTransaction<T>(fn: () => T, mode: 'read' | 'write' = 'write'): T {
    const actionStart = this.rollbackActions.length
    const depth = this.txDepth
    const savepointName = `sp_${depth}`
    if (depth === 0) {
      this.db.exec(mode === 'read' ? 'BEGIN;' : 'BEGIN IMMEDIATE;')
    } else {
      this.db.exec(`SAVEPOINT ${savepointName};`)
    }
    this.txDepth += 1
    try {
      const result = fn()
      if (depth === 0) {
        this.db.exec('COMMIT;')
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${savepointName};`)
      }
      return result
    } catch (error) {
      const actions = this.rollbackActions.splice(actionStart)
      try {
        for (const undo of actions.reverse()) undo()
      } finally {
        if (depth === 0) {
          if (this.db.isTransaction) this.db.exec('ROLLBACK;')
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${savepointName};`)
          this.db.exec(`RELEASE SAVEPOINT ${savepointName};`)
        }
      }
      throw error
    } finally {
      if (depth === 0) this.rollbackActions.length = 0
      this.txDepth = depth
    }
  }

  close(): void {
    this.db.close()
  }
}
