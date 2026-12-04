import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { hostname } from 'node:os'
import type { TopiaEngine } from '@topia/core'
import type { RemoteServerConfig } from '../shared/ipc'

export interface RemoteSyncManifest {
  version: 1
  revision: number
  updatedAt: number
  deviceId: string
  deviceName: string
  workspaceName: string
  workspaceIcon?: string
  snapshotFile: string
  assetPaths: string[]
  recentSnapshots: string[]
}

const MAX_RETAINED_SNAPSHOTS = 5
const REQUEST_TIMEOUT_MS = 20_000

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Server URL must start with http:// or https://')
  }
  return trimmed.replace(/\/+$/, '')
}

function buildAuthHeaders(config: RemoteServerConfig): Record<string, string> {
  const headers: Record<string, string> = {}
  const user = config.username?.trim() ?? ''
  const pass = config.password ?? ''
  if (user || pass) {
    if (!user && pass) {
      headers.Authorization = `Bearer ${pass}`
    } else {
      headers.Authorization = `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`
    }
  }
  return headers
}

function joinRemoteUrl(baseUrl: string, ...segments: string[]): string {
  const encoded = segments
    .flatMap((seg) => seg.split('/'))
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
  return `${normalizeBaseUrl(baseUrl)}/${encoded.join('/')}`
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function ensureRemoteCollection(baseUrl: string, headers: Record<string, string>, relPath = ''): Promise<void> {
  const parts = relPath.split('/').filter(Boolean)
  let current = normalizeBaseUrl(baseUrl)

  // Ensure base URL directory itself exists (ignore 405 Method Not Allowed / 301 / 409)
  try {
    await fetchWithTimeout(current, { method: 'MKCOL', headers })
  } catch {
    // Best-effort
  }

  for (const part of parts) {
    current = `${current}/${encodeURIComponent(part)}`
    const res = await fetchWithTimeout(current, { method: 'MKCOL', headers })
    if (!res.ok && res.status !== 405 && res.status !== 409 && res.status !== 301) {
      throw new Error(`Failed to create remote folder ${part} (HTTP ${res.status})`)
    }
  }
}

export async function testRemoteServerConnection(
  config: RemoteServerConfig
): Promise<{ ok: boolean; message: string }> {
  try {
    const baseUrl = normalizeBaseUrl(config.url)
    const headers = buildAuthHeaders(config)
    const res = await fetchWithTimeout(baseUrl, {
      method: 'OPTIONS',
      headers
    })
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: `Authentication failed (HTTP ${res.status})` }
    }
    if (res.ok || res.status === 204 || res.status === 405) {
      return { ok: true, message: 'Connected successfully' }
    }
    // Fallback HEAD check for servers that reject OPTIONS
    const headRes = await fetchWithTimeout(baseUrl, { method: 'HEAD', headers })
    if (headRes.status === 401 || headRes.status === 403) {
      return { ok: false, message: `Authentication failed (HTTP ${headRes.status})` }
    }
    if (headRes.ok || headRes.status === 404) {
      return { ok: true, message: 'Connected successfully' }
    }
    return { ok: false, message: `Server returned HTTP ${res.status}` }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function readRemoteManifest(config: RemoteServerConfig): Promise<RemoteSyncManifest | null> {
  const headers = buildAuthHeaders(config)
  const url = joinRemoteUrl(config.url, 'sync-manifest.json')
  const res = await fetchWithTimeout(url, { method: 'GET', headers })
  if (res.status === 404) return null
  if (!res.ok) {
    throw new Error(`Failed to read remote manifest (HTTP ${res.status})`)
  }
  const raw = (await res.json()) as Partial<RemoteSyncManifest>
  if (raw.version !== 1 || typeof raw.snapshotFile !== 'string') return null
  return {
    version: 1,
    revision: typeof raw.revision === 'number' ? raw.revision : 1,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : 'unknown',
    deviceName: typeof raw.deviceName === 'string' ? raw.deviceName : 'Device',
    workspaceName: typeof raw.workspaceName === 'string' ? raw.workspaceName : 'Topia',
    workspaceIcon: typeof raw.workspaceIcon === 'string' ? raw.workspaceIcon : undefined,
    snapshotFile: raw.snapshotFile,
    assetPaths: Array.isArray(raw.assetPaths) ? raw.assetPaths.filter((p): p is string => typeof p === 'string') : [],
    recentSnapshots: Array.isArray(raw.recentSnapshots)
      ? raw.recentSnapshots.filter((s): s is string => typeof s === 'string')
      : [raw.snapshotFile]
  }
}

function collectRelativeFiles(rootDir: string, currentDir = rootDir, acc: string[] = []): string[] {
  if (!existsSync(currentDir)) return acc
  for (const entry of readdirSync(currentDir)) {
    const full = join(currentDir, entry)
    let st
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) {
      collectRelativeFiles(rootDir, full, acc)
    } else if (st.isFile()) {
      acc.push(relative(rootDir, full).split(sep).join('/'))
    }
  }
  return acc
}

export async function pushWorkspaceToRemoteServer(
  engine: TopiaEngine,
  config: RemoteServerConfig,
  deviceId: string
): Promise<RemoteSyncManifest> {
  const baseUrl = normalizeBaseUrl(config.url)
  const headers = buildAuthHeaders(config)

  await ensureRemoteCollection(baseUrl, headers, 'snapshots')
  await ensureRemoteCollection(baseUrl, headers, 'assets')

  const existing = await readRemoteManifest(config).catch(() => null)
  const revision = (existing?.revision ?? 0) + 1
  const now = Date.now()
  const snapshotFile = `rev-${String(revision).padStart(6, '0')}-${now}-${deviceId}.sqlite`
  const tempLocalSnapshot = join(engine.workspaceDir, `.remote-push-${now}.sqlite`)

  let snapshotBytes: Buffer
  try {
    engine.db.prepare('VACUUM INTO ?').run(tempLocalSnapshot)
    snapshotBytes = readFileSync(tempLocalSnapshot)
  } finally {
    rmSync(tempLocalSnapshot, { force: true })
  }

  const putSnap = await fetchWithTimeout(joinRemoteUrl(baseUrl, 'snapshots', snapshotFile), {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    body: new Uint8Array(snapshotBytes)
  })
  if (!putSnap.ok) {
    throw new Error(`Failed to upload snapshot (HTTP ${putSnap.status})`)
  }

  // Incrementally upload missing content-addressed assets
  const localAssetsRoot = join(engine.workspaceDir, 'assets')
  const assetPaths = collectRelativeFiles(localAssetsRoot)
  const ensuredSubdirs = new Set<string>()
  for (const relPath of assetPaths) {
    const assetUrl = joinRemoteUrl(baseUrl, 'assets', relPath)
    const head = await fetchWithTimeout(assetUrl, { method: 'HEAD', headers })
    if (head.ok) continue

    const subdir = dirname(relPath)
    if (subdir && subdir !== '.' && !ensuredSubdirs.has(subdir)) {
      await ensureRemoteCollection(baseUrl, headers, `assets/${subdir}`)
      ensuredSubdirs.add(subdir)
    }

    const bytes = readFileSync(join(localAssetsRoot, ...relPath.split('/')))
    const upload = await fetchWithTimeout(assetUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(bytes)
    })
    if (!upload.ok) {
      throw new Error(`Failed to upload asset ${relPath} (HTTP ${upload.status})`)
    }
  }

  const prevList = existing?.recentSnapshots ?? []
  const allSnapshots = [snapshotFile, ...prevList.filter((s) => s !== snapshotFile)]
  const recentSnapshots = allSnapshots.slice(0, MAX_RETAINED_SNAPSHOTS)
  const staleSnapshots = allSnapshots.slice(MAX_RETAINED_SNAPSHOTS)

  const snapshot = engine.getSnapshot()
  const space = snapshot.spaces[0]
  const manifest: RemoteSyncManifest = {
    version: 1,
    revision,
    updatedAt: now,
    deviceId,
    deviceName: hostname(),
    workspaceName: space?.name || existing?.workspaceName || 'Topia',
    workspaceIcon: space?.icon ?? existing?.workspaceIcon,
    snapshotFile,
    assetPaths,
    recentSnapshots
  }

  const putManifest = await fetchWithTimeout(joinRemoteUrl(baseUrl, 'sync-manifest.json'), {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(manifest, null, 2)
  })
  if (!putManifest.ok) {
    throw new Error(`Failed to update remote manifest (HTTP ${putManifest.status})`)
  }

  // Best-effort cleanup of old snapshots
  for (const stale of staleSnapshots) {
    try {
      await fetchWithTimeout(joinRemoteUrl(baseUrl, 'snapshots', stale), { method: 'DELETE', headers })
    } catch {
      // Ignore cleanup errors
    }
  }

  return manifest
}

export async function pullWorkspaceFromRemoteServer(
  localWorkspaceDir: string,
  config: RemoteServerConfig
): Promise<RemoteSyncManifest | null> {
  const baseUrl = normalizeBaseUrl(config.url)
  const headers = buildAuthHeaders(config)
  const manifest = await readRemoteManifest(config)
  if (!manifest) return null

  const snapRes = await fetchWithTimeout(joinRemoteUrl(baseUrl, 'snapshots', manifest.snapshotFile), {
    method: 'GET',
    headers
  })
  if (!snapRes.ok) {
    throw new Error(`Failed to download remote snapshot (HTTP ${snapRes.status})`)
  }
  const snapBuf = Buffer.from(await snapRes.arrayBuffer())

  mkdirSync(localWorkspaceDir, { recursive: true })
  const localDb = join(localWorkspaceDir, 'workspace.sqlite')
  const tmpDb = join(localWorkspaceDir, `.remote-pull-${Date.now()}.sqlite`)
  writeFileSync(tmpDb, snapBuf)
  rmSync(`${localDb}-wal`, { force: true })
  rmSync(`${localDb}-shm`, { force: true })
  renameSync(tmpDb, localDb)

  // Incrementally download any missing content-addressed assets
  const localAssetsRoot = join(localWorkspaceDir, 'assets')
  for (const relPath of manifest.assetPaths) {
    const localAsset = join(localAssetsRoot, ...relPath.split('/'))
    if (existsSync(localAsset)) continue
    const assetRes = await fetchWithTimeout(joinRemoteUrl(baseUrl, 'assets', relPath), {
      method: 'GET',
      headers
    })
    if (!assetRes.ok) continue
    mkdirSync(dirname(localAsset), { recursive: true })
    const tmpAsset = `${localAsset}.tmp-${Date.now()}`
    writeFileSync(tmpAsset, Buffer.from(await assetRes.arrayBuffer()))
    renameSync(tmpAsset, localAsset)
  }

  return manifest
}
