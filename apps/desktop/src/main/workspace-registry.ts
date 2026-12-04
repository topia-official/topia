import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import type { RemoteServerConfig, WorkspaceEntry, WorkspaceListResult, WorkspaceStorageType } from '../shared/ipc'
import { detectCloudFolders } from './cloud-sync'

interface PersistedWorkspaceRegistry {
  activePath: string
  workspaces: WorkspaceEntry[]
}

export function getDefaultWorkspacesRootDir(): string {
  return join(homedir(), '.topia', 'workspaces')
}

function getRegistryPath(userDataDir: string): string {
  return join(userDataDir, 'workspaces.json')
}

function normalizePath(targetPath: string): string {
  return resolve(targetPath)
}

export function createWorkspaceFolderName(name: string, parentDir: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64)
  const base = cleaned || 'workspace'
  let candidate = base
  let index = 2
  while (existsSync(join(parentDir, candidate))) {
    candidate = `${base}-${index}`
    index += 1
  }
  return candidate
}

export class WorkspaceRegistry {
  private readonly filePath: string
  private state: PersistedWorkspaceRegistry

  constructor(userDataDir: string, defaultWorkspaceDir: string) {
    this.filePath = getRegistryPath(userDataDir)
    this.state = this.load(normalizePath(defaultWorkspaceDir))
  }

  private load(defaultDir: string): PersistedWorkspaceRegistry {
    try {
      if (existsSync(this.filePath)) {
        const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedWorkspaceRegistry>
        const workspaces: WorkspaceEntry[] = Array.isArray(raw.workspaces)
          ? raw.workspaces
              .filter((item): item is WorkspaceEntry => Boolean(item && typeof item.path === 'string' && typeof item.name === 'string'))
              .map((item) => ({
                ...item,
                path: normalizePath(item.path),
                storage: (item.storage === 'cloud' || item.storage === 'server' ? item.storage : 'local') as WorkspaceStorageType,
                syncDir: typeof item.syncDir === 'string' && item.syncDir.trim() ? normalizePath(item.syncDir) : undefined,
                cloudProvider: typeof item.cloudProvider === 'string' ? item.cloudProvider : undefined,
                remoteServer:
                  item.remoteServer && typeof item.remoteServer.url === 'string'
                    ? {
                        url: item.remoteServer.url.trim(),
                        username: typeof item.remoteServer.username === 'string' ? item.remoteServer.username : undefined,
                        password: typeof item.remoteServer.password === 'string' ? item.remoteServer.password : undefined
                      }
                    : undefined,
                lastSyncedAt: typeof item.lastSyncedAt === 'number' ? item.lastSyncedAt : undefined
              }))
          : []
        const activePath =
          typeof raw.activePath === 'string' && raw.activePath.trim()
            ? normalizePath(raw.activePath)
            : workspaces[0]?.path ?? defaultDir

        if (!workspaces.some((item) => item.path === activePath)) {
          workspaces.unshift({
            id: activePath,
            name: basename(activePath) === 'default' ? 'Topia' : basename(activePath),
            path: activePath,
            storage: 'local',
            lastOpenedAt: Date.now()
          })
        }
        return { activePath, workspaces }
      }
    } catch {
      // Fall back to default workspace if registry JSON is corrupted
    }

    const initial: PersistedWorkspaceRegistry = {
      activePath: defaultDir,
      workspaces: [
        {
          id: defaultDir,
          name: basename(defaultDir) === 'default' ? 'Topia' : basename(defaultDir),
          path: defaultDir,
          storage: 'local',
          lastOpenedAt: Date.now()
        }
      ]
    }
    this.save(initial)
    return initial
  }

  private save(next: PersistedWorkspaceRegistry = this.state): void {
    try {
      mkdirSync(join(this.filePath, '..'), { recursive: true })
      writeFileSync(this.filePath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
    } catch {
      // Non-fatal if userData is temporarily unwritable
    }
  }

  getActivePath(): string {
    return this.state.activePath
  }

  getActiveEntry(): WorkspaceEntry | undefined {
    return this.state.workspaces.find((item) => item.path === this.state.activePath)
  }

  findBySyncDir(syncDir: string): WorkspaceEntry | undefined {
    const normalized = normalizePath(syncDir)
    return this.state.workspaces.find((item) => item.syncDir === normalized)
  }

  list(): WorkspaceListResult {
    return {
      activePath: this.state.activePath,
      workspaces: [...this.state.workspaces].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt),
      defaultRootDir: getDefaultWorkspacesRootDir(),
      detectedCloudFolders: detectCloudFolders()
    }
  }

  upsert(entry: {
    path: string
    name?: string
    icon?: string
    storage?: WorkspaceStorageType
    syncDir?: string
    cloudProvider?: string
    remoteServer?: RemoteServerConfig | null
    lastSyncedAt?: number
    activate?: boolean
  }): WorkspaceEntry {
    const normalized = normalizePath(entry.path)
    const existing = this.state.workspaces.find((item) => item.path === normalized)
    const now = Date.now()
    const storage: WorkspaceStorageType = entry.storage ?? existing?.storage ?? 'local'
    const nextEntry: WorkspaceEntry = {
      id: normalized,
      name: entry.name?.trim() || existing?.name || (basename(normalized) === 'default' ? 'Topia' : basename(normalized)),
      icon: entry.icon !== undefined ? entry.icon : existing?.icon,
      path: normalized,
      storage,
      syncDir: entry.syncDir !== undefined ? (entry.syncDir ? normalizePath(entry.syncDir) : undefined) : existing?.syncDir,
      cloudProvider: entry.cloudProvider !== undefined ? entry.cloudProvider : existing?.cloudProvider,
      remoteServer: entry.remoteServer !== undefined ? (entry.remoteServer ?? undefined) : existing?.remoteServer,
      lastSyncedAt: entry.lastSyncedAt !== undefined ? entry.lastSyncedAt : existing?.lastSyncedAt,
      lastOpenedAt: entry.activate ? now : existing?.lastOpenedAt ?? now
    }

    const rest = this.state.workspaces.filter((item) => item.path !== normalized)
    this.state = {
      activePath: entry.activate ? normalized : this.state.activePath,
      workspaces: [nextEntry, ...rest]
    }
    this.save()
    return nextEntry
  }

  remove(targetPath: string): void {
    const normalized = normalizePath(targetPath)
    if (normalized === this.state.activePath) return
    this.state = {
      ...this.state,
      workspaces: this.state.workspaces.filter((item) => item.path !== normalized)
    }
    this.save()
  }
}
