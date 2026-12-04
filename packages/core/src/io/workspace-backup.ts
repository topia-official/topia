import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import type { TopiaEngine } from '../engine/workspace-service.js'
import { SqliteDatabase } from '../db/database.js'
import { AssetStore } from '../engine/asset-store.js'

export function createWorkspaceBackup(engine: TopiaEngine, backupRootDir?: string): {
  backupDir: string
  timestamp: number
} {
  const root = resolve(backupRootDir ?? join(engine.workspaceDir, 'snapshots'))
  mkdirSync(root, { recursive: true })
  const staging = mkdtempSync(join(root, '.backup-'))
  try {
    // VACUUM INTO includes committed WAL frames and also works for in-memory workspaces.
    const snapshot = join(staging, 'workspace.sqlite')
    engine.db.prepare('VACUUM INTO ?').run(snapshot)
    mkdirSync(join(staging, 'assets'))
    // Read the snapshot's manifest: another process may import more assets during the copy.
    // AssetStore files are content-addressed and immutable.
    const db = new SqliteDatabase(snapshot)
    try {
      const assets = new AssetStore(db, engine.workspaceDir)
      const assetRoot = realpathSync(assets.assetsDir) + sep
      for (const asset of assets.listAssets()) {
        const source = assets.resolveAssetFilePath(asset.id)
        if (!source) throw new Error(`Missing asset in backup: ${asset.filename} (${asset.id})`)
        if (!realpathSync(source.filePath).startsWith(assetRoot)) throw new Error(`Invalid backup asset: ${asset.id}`)
        const target = join(staging, 'assets', asset.relative_path)
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(source.filePath, target)
      }
    } finally {
      db.close()
    }

    let timestamp = Date.now()
    while (true) {
      const backupDir = join(root, `backup-${timestamp}`)
      try {
        renameSync(staging, backupDir)
        return { backupDir, timestamp }
      } catch (error) {
        if (!['ENOTEMPTY', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
        timestamp++
      }
    }
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    throw error
  }
}
