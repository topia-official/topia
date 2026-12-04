import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { workspaceAssetUrl } from '../asset-url.js'
import type { SqliteDatabase } from '../db/database.js'
import type { AssetRecord } from '../types/workspace.js'

import type { TransactionAuthor } from '../types/transaction.js'

export interface PutAssetInput {
  author?: TransactionAuthor
  filename: string
  mimeType: string
  data: Uint8Array
}

export class AssetStore {
  readonly assetsDir: string
  private readonly db: SqliteDatabase

  constructor(db: SqliteDatabase, workspaceDir: string) {
    this.db = db
    this.assetsDir = resolve(workspaceDir, 'assets')
    mkdirSync(this.assetsDir, { recursive: true })
  }

  putAsset(input: PutAssetInput): AssetRecord {
    const hash = createHash('sha256').update(input.data).digest('hex')
    return this.db.runInTransaction(() => this.storeByHash(input, hash))
  }

  private storeByHash(input: PutAssetInput, hash: string): AssetRecord {
    const existing = this.db.get<AssetRecord>(
      'SELECT * FROM assets WHERE hash = ?',
      hash
    )
    if (existing) {
      const absPath = this.resolvePathSafe(existing.relative_path)
      if (!existsSync(absPath)) {
        mkdirSync(resolve(absPath, '..'), { recursive: true })
        writeFileSync(absPath, input.data)
      }
      return existing
    }

    const id = randomUUID()
    const rawExt = extname(input.filename).toLowerCase()
    const safeExt = /^\.[a-z0-9]{1,12}$/.test(rawExt) ? rawExt : ''
    const bucket = hash.slice(0, 2)
    const relativePath = `${bucket}/${hash}${safeExt}`
    const absPath = this.resolvePathSafe(relativePath)

    mkdirSync(resolve(absPath, '..'), { recursive: true })
    if (!existsSync(absPath)) {
      this.db.onRollback(() => rmSync(absPath, { force: true }))
    }
    writeFileSync(absPath, input.data)

    const now = Date.now()
    const record: AssetRecord = {
      id,
      hash,
      filename: input.filename || `asset${safeExt}`,
      mime_type: input.mimeType || 'application/octet-stream',
      size_bytes: input.data.byteLength,
      relative_path: relativePath,
      created_time: now,
      author: input.author ?? 'user'
    }

    this.db.run(
      `INSERT INTO assets (id, hash, filename, mime_type, size_bytes, relative_path, created_time, author)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      record.id,
      record.hash,
      record.filename,
      record.mime_type,
      record.size_bytes,
      record.relative_path,
      record.created_time,
      record.author ?? 'user'
    )

    return record
  }

  getAsset(id: string): AssetRecord | undefined {
    return this.db.get<AssetRecord>('SELECT * FROM assets WHERE id = ?', id)
  }

  listAssets(): AssetRecord[] {
    return this.db.all<AssetRecord>('SELECT * FROM assets ORDER BY created_time DESC')
  }

  resolveAssetFilePath(id: string): { asset: AssetRecord; filePath: string } | undefined {
    const asset = this.getAsset(id)
    if (!asset) return undefined
    const filePath = this.resolvePathSafe(asset.relative_path)
    if (!existsSync(filePath)) return undefined
    return { asset, filePath }
  }

  private resolvePathSafe(relativePath: string): string {
    const resolved = resolve(this.assetsDir, relativePath)
    if (!resolved.startsWith(this.assetsDir + sep) && resolved !== this.assetsDir) {
      throw new Error(`Invalid asset path traversal attempt: ${relativePath}`)
    }
    return resolved
  }

  static getProtocolUrl(assetId: string): string {
    return workspaceAssetUrl(assetId)
  }
}

export function getDefaultWorkspaceDir(homeDir: string): string {
  const branded = join(homeDir, '.topia', 'default')
  const legacy = join(homeDir, '.localnotion', 'default')
  return !existsSync(join(branded, 'workspace.sqlite')) && existsSync(join(legacy, 'workspace.sqlite'))
    ? legacy : branded
}

export function getWorkspaceDirOverride(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.TOPIA_WORKSPACE_DIR || env.LOCALNOTION_WORKSPACE_DIR || undefined
}
