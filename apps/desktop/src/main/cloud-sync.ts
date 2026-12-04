import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { homedir, hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import type { TopiaEngine } from '@topia/core'
import type { DetectedCloudFolder } from '../shared/ipc'

export interface CloudSyncManifest {
  version: 1
  revision: number
  updatedAt: number
  deviceId: string
  deviceName: string
  workspaceName: string
  workspaceIcon?: string
  snapshotFile: string
}

const MAX_RETAINED_SNAPSHOTS = 5

export function detectCloudFolders(): DetectedCloudFolder[] {
  const home = homedir()
  const found: Array<{ provider: string; rawLabel?: string; isOneDrive?: boolean; path: string; realPath: string }> = []
  const seenRealPaths = new Set<string>()

  const add = (provider: string, dir: string | undefined, opts?: { rawLabel?: string; isOneDrive?: boolean }) => {
    if (!dir) return
    const normalized = resolve(dir)
    if (!existsSync(normalized)) return
    let real = normalized
    try {
      real = realpathSync(normalized)
    } catch {
      // Keep resolved path if realpath fails
    }
    if (seenRealPaths.has(real)) return
    seenRealPaths.add(real)
    found.push({
      provider,
      rawLabel: opts?.rawLabel,
      isOneDrive: opts?.isOneDrive,
      path: normalized,
      realPath: real
    })
  }

  // Windows environment variables (standard for OneDrive on Windows)
  add('OneDrive', process.env.OneDrive, { isOneDrive: true })
  add('OneDrive', process.env.OneDriveConsumer, { rawLabel: 'Personal', isOneDrive: true })
  add('OneDrive', process.env.OneDriveCommercial, { rawLabel: 'Work', isOneDrive: true })

  // macOS CloudStorage (OneDrive, Google Drive, Dropbox, etc.)
  const cloudStorageRoot = join(home, 'Library', 'CloudStorage')
  try {
    if (existsSync(cloudStorageRoot)) {
      for (const entry of readdirSync(cloudStorageRoot)) {
        const full = join(cloudStorageRoot, entry)
        try {
          if (!statSync(full).isDirectory()) continue
        } catch {
          continue
        }
        if (/^OneDrive/i.test(entry)) {
          const suffix = entry.replace(/^OneDrive-?/i, '').trim()
          const normalizedSuffix = /^(个人|personal)$/i.test(suffix) ? 'Personal' : suffix
          add('OneDrive', full, { rawLabel: normalizedSuffix || undefined, isOneDrive: true })
        } else if (/^GoogleDrive/i.test(entry)) {
          add('Google Drive', full)
        } else if (/^Dropbox/i.test(entry)) {
          add('Dropbox', full)
        }
      }
    }
  } catch {
    // Ignore permission errors scanning CloudStorage
  }

  // Standard cross-platform cloud paths (deduplicated against symlinks above via realpathSync)
  add('OneDrive', join(home, 'OneDrive'), { isOneDrive: true })
  add('iCloud Drive', join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'))
  add('iCloud Drive', join(home, 'iCloudDrive'))
  add('Dropbox', join(home, 'Dropbox'))
  add('Nextcloud', join(home, 'Nextcloud'))

  const oneDriveCount = found.filter((item) => item.isOneDrive).length
  return found.map((item) => {
    const provider =
      item.isOneDrive && oneDriveCount > 1 && item.rawLabel
        ? `OneDrive (${item.rawLabel})`
        : item.provider
    return {
      provider,
      path: item.path,
      suggestedSyncDir: join(item.path, 'Topia')
    }
  })
}

export function getOrCreateDeviceId(userDataDir: string): string {
  const filePath = join(userDataDir, 'device-id.txt')
  try {
    if (existsSync(filePath)) {
      const existing = readFileSync(filePath, 'utf8').trim()
      if (existing) return existing
    }
    mkdirSync(userDataDir, { recursive: true })
    const created = randomUUID().slice(0, 8)
    writeFileSync(filePath, created, 'utf8')
    return created
  } catch {
    return 'local'
  }
}

export function isCloudSyncDirectory(dir: string): boolean {
  return existsSync(join(resolve(dir), 'sync-manifest.json'))
}

export function readCloudManifest(syncDir: string): CloudSyncManifest | null {
  const manifestPath = join(resolve(syncDir), 'sync-manifest.json')
  try {
    if (!existsSync(manifestPath)) return null
    const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<CloudSyncManifest>
    if (raw.version !== 1 || typeof raw.snapshotFile !== 'string') return null
    return {
      version: 1,
      revision: typeof raw.revision === 'number' ? raw.revision : 1,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : 'unknown',
      deviceName: typeof raw.deviceName === 'string' ? raw.deviceName : 'Device',
      workspaceName: typeof raw.workspaceName === 'string' ? raw.workspaceName : basename(syncDir),
      workspaceIcon: typeof raw.workspaceIcon === 'string' ? raw.workspaceIcon : undefined,
      snapshotFile: raw.snapshotFile
    }
  } catch {
    return null
  }
}

function copyMissingFilesRecursive(srcDir: string, dstDir: string): void {
  if (!existsSync(srcDir)) return
  mkdirSync(dstDir, { recursive: true })
  for (const entry of readdirSync(srcDir)) {
    const srcPath = join(srcDir, entry)
    const dstPath = join(dstDir, entry)
    let st
    try {
      st = statSync(srcPath)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      copyMissingFilesRecursive(srcPath, dstPath)
    } else if (st.isFile() && !existsSync(dstPath)) {
      mkdirSync(dirname(dstPath), { recursive: true })
      const tmpPath = `${dstPath}.tmp-${process.pid}-${Date.now()}`
      copyFileSync(srcPath, tmpPath)
      renameSync(tmpPath, dstPath)
    }
  }
}

function pruneOldSnapshots(snapshotsDir: string, keepFile: string): void {
  try {
    const files = readdirSync(snapshotsDir)
      .filter((name) => name.endsWith('.sqlite') && name !== keepFile)
      .map((name) => {
        const full = join(snapshotsDir, name)
        try {
          return { name, full, mtime: statSync(full).mtimeMs }
        } catch {
          return null
        }
      })
      .filter((item): item is { name: string; full: string; mtime: number } => item !== null)
      .sort((a, b) => b.mtime - a.mtime)

    for (const stale of files.slice(MAX_RETAINED_SNAPSHOTS - 1)) {
      try {
        rmSync(stale.full, { force: true })
      } catch {
        // Ignore if OneDrive is still holding a read handle
      }
    }
  } catch {
    // Non-fatal cleanup error
  }
}

/**
 * Safely push the local SQLite workspace to a cloud-synced folder (OneDrive / iCloud / Dropbox).
 * Uses SQLite `VACUUM INTO` into an immutable revisioned file so OneDrive never corrupts an active WAL database.
 */
export function pushWorkspaceToCloudFolder(
  engine: TopiaEngine,
  syncDir: string,
  deviceId: string
): CloudSyncManifest {
  const root = resolve(syncDir)
  const snapshotsDir = join(root, 'snapshots')
  const remoteAssetsDir = join(root, 'assets')
  mkdirSync(snapshotsDir, { recursive: true })
  mkdirSync(remoteAssetsDir, { recursive: true })

  const existing = readCloudManifest(root)
  const revision = (existing?.revision ?? 0) + 1
  const now = Date.now()
  const snapshotFile = `rev-${String(revision).padStart(6, '0')}-${now}-${deviceId}.sqlite`
  const tempLocalSnapshot = join(engine.workspaceDir, `.sync-push-${now}.sqlite`)
  const targetSnapshot = join(snapshotsDir, snapshotFile)

  try {
    engine.db.prepare('VACUUM INTO ?').run(tempLocalSnapshot)
    const tempRemoteSnapshot = join(snapshotsDir, `.${snapshotFile}.tmp`)
    copyFileSync(tempLocalSnapshot, tempRemoteSnapshot)
    renameSync(tempRemoteSnapshot, targetSnapshot)
  } finally {
    rmSync(tempLocalSnapshot, { force: true })
  }

  // Incremental copy of content-addressed immutable assets
  copyMissingFilesRecursive(join(engine.workspaceDir, 'assets'), remoteAssetsDir)

  const snapshot = engine.getSnapshot()
  const space = snapshot.spaces[0]
  const manifest: CloudSyncManifest = {
    version: 1,
    revision,
    updatedAt: now,
    deviceId,
    deviceName: hostname(),
    workspaceName: space?.name || existing?.workspaceName || basename(root),
    workspaceIcon: space?.icon ?? existing?.workspaceIcon,
    snapshotFile
  }

  const manifestTmp = join(root, `.sync-manifest-${now}.tmp`)
  writeFileSync(manifestTmp, JSON.stringify(manifest, null, 2), 'utf8')
  renameSync(manifestTmp, join(root, 'sync-manifest.json'))

  pruneOldSnapshots(snapshotsDir, snapshotFile)
  return manifest
}

/**
 * Pull the latest immutable snapshot & missing assets from a cloud-synced folder into a closed local workspace directory.
 * Caller must close the active TopiaEngine before invoking this function.
 */
export function pullWorkspaceFromCloudFolder(
  localWorkspaceDir: string,
  syncDir: string
): CloudSyncManifest | null {
  const root = resolve(syncDir)
  const manifest = readCloudManifest(root)
  if (!manifest) return null

  const remoteSnapshot = join(root, 'snapshots', manifest.snapshotFile)
  if (!existsSync(remoteSnapshot)) {
    throw new Error(`云盘快照文件尚未下载完成：${manifest.snapshotFile}`)
  }

  mkdirSync(localWorkspaceDir, { recursive: true })
  const localDb = join(localWorkspaceDir, 'workspace.sqlite')
  const tmpDb = join(localWorkspaceDir, `.workspace-pull-${Date.now()}.sqlite`)
  copyFileSync(remoteSnapshot, tmpDb)

  // Clean up any stale WAL/SHM files before replacing the main SQLite file
  rmSync(`${localDb}-wal`, { force: true })
  rmSync(`${localDb}-shm`, { force: true })
  renameSync(tmpDb, localDb)

  // Incrementally pull any missing content-addressed assets
  copyMissingFilesRecursive(join(root, 'assets'), join(localWorkspaceDir, 'assets'))

  return manifest
}
