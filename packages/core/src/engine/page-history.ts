import type { SqliteDatabase } from '../db/database.js'
import type { Operation, TableName } from '../types/transaction.js'

interface Owner {
  type?: string
  parent_table?: TableName
  parent_id?: string
  collection_id?: string
  block_id?: string
}

type Lookup = (table: TableName, id: string) => Owner | undefined

const ownerQueries: Partial<Record<TableName, string>> = {
  block: 'SELECT type, parent_table, parent_id FROM blocks WHERE id = ?',
  collection: 'SELECT parent_id FROM collections WHERE id = ?',
  collection_view: 'SELECT collection_id FROM collection_views WHERE id = ?',
  comment: 'SELECT block_id FROM comments WHERE id = ?'
}

export function ownerLookup(db: SqliteDatabase): Lookup {
  const cache = new Map<string, Owner | undefined>()
  return (table, id) => {
    const sql = ownerQueries[table]
    if (!sql) return undefined
    const key = table + ':' + id
    if (!cache.has(key)) cache.set(key, db.get<Owner>(sql, id))
    return cache.get(key)
  }
}

export function collectHistoryPages(ops: Operation[], lookup: Lookup, pages = new Set<string>()): Set<string> {
  const visited = new Set<string>()
  for (const op of ops) {
    let table: TableName | undefined = op.table
    let id: string | undefined = op.id
    while (id && table && table !== 'space') {
      const key: string = table + ':' + id
      if (visited.has(key)) break
      visited.add(key)
      const owner: Owner | undefined = lookup(table, id)
      if (!owner) break
      if (table === 'block' && (owner.type === 'page' || owner.type === 'collection_view_page')) pages.add(id)
      switch (table) {
        case 'block':
          table = owner.parent_table
          id = owner.parent_id
          break
        case 'collection_view':
          table = 'collection'
          id = owner.collection_id
          break
        case 'comment':
          table = 'block'
          id = owner.block_id
          break
        case 'collection':
          table = 'block'
          id = owner.parent_id
          break
      }
    }
  }
  return pages
}

export function indexHistoryPages(db: SqliteDatabase, txId: string, pages: Set<string>): void {
  const insert = db.prepare('INSERT INTO transaction_pages(page_id, transaction_id) VALUES (?, ?)')
  for (const page of pages) insert.run(page, txId)
}

// Upgrade existing workspaces by walking the log backwards in commit order.
// Only ownership fields need replaying. Never apply the inverse to the actual workspace.
export function initializePageHistory(db: SqliteDatabase): void {
  db.runInTransaction(() => {
    if (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'transaction_pages'")) return
    db.exec(`CREATE TABLE transaction_pages (
      page_id TEXT NOT NULL, transaction_id TEXT NOT NULL REFERENCES transactions(id),
      PRIMARY KEY(page_id, transaction_id)
    ) WITHOUT ROWID`)
    const current = ownerLookup(db)
    const overlay = new Map<string, Owner | undefined>()
    const lookup: Lookup = (table, id) => {
      const key = table + ':' + id
      return overlay.has(key) ? overlay.get(key) : current(table, id)
    }
    const fields = ['type', 'parent_table', 'parent_id', 'collection_id', 'block_id']
    for (const row of db.prepare('SELECT id, operations, inverse_operations FROM transactions ORDER BY rowid DESC').iterate()) {
      const ops = JSON.parse(String(row.operations)) as Operation[]
      const pages = collectHistoryPages(ops, lookup)
      for (const inv of JSON.parse(String(row.inverse_operations)) as Operation[]) {
        if (inv.table === 'space') continue
        const key = inv.table + ':' + inv.id
        if (!inv.path.length) {
          if (inv.command === 'delete') {
            overlay.set(key, undefined)
          } else if (inv.command === 'set' || inv.command === 'update') {
            const previous = inv.command === 'update' ? lookup(inv.table, inv.id) : {}
            const values = Object.entries(inv.args as Owner).filter(([field]) => fields.includes(field))
            overlay.set(key, { ...previous, ...Object.fromEntries(values) })
          }
        } else if (inv.path.length === 1 && fields.includes(inv.path[0])) {
          overlay.set(key, { ...lookup(inv.table, inv.id), [inv.path[0]]: inv.command === 'delete' ? undefined : inv.args })
        }
      }
      indexHistoryPages(db, String(row.id), collectHistoryPages(ops, lookup, pages))
    }
  })
}
