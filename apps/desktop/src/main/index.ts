import { registerWebSharing } from './web-sharing'
import { createReadStream, existsSync, mkdirSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  protocol,
  shell,
  type MenuItemConstructorOptions
} from 'electron'
import {
  createWorkspaceBackup,
  externalLinkUrl,
  audioMimeType,
  pdfMimeType,
  videoMimeType,
  exportPageToMarkdown,
  exportWorkspaceToDirectory,
  getDefaultWorkspaceDir,
  getWorkspaceDirOverride,
  parseWorkspaceAssetUrl,
  WORKSPACE_ASSET_SCHEMES,
  importWorkspaceDirectory,
  TopiaEngine,
  MAX_CLIPBOARD_IMAGE_PIXELS,
  imageMimeType,
  SVG_CONTENT_POLICY,
  SVG_MIME_TYPE,
  type BlockFormat,
  type BlockDropPlacement,
  type BlockProperties,
  type BlockRecord,
  type BlockSelectionCommand,
  type BlockType,
  type SlashBlockFormatInput,
  type ClipboardParagraph,
  type TextFormatRange,
  type TextFormatMark,
  type TextFormatMode,
  type CollectionRecord,
  type CollectionViewRecord,
  type CreateSimpleTableInput,
  type SimpleTableEdit,
  type CreateBlockInput,
  type CreateDatabaseInput,
  type DatabaseViewPastePlacement,
  type InsertLinkedDatabaseInput,
  type DatabaseCellChange,
  type DatabaseButtonConfig,
  type DatabaseColorRule,
  type DatabaseAttachmentInput,
  type DatabaseFormSettings,
  type DatabaseFormPropertyInput,
  type DatabaseCellUpdateOptions,
  type DatabaseOptionEdit,
  type DatabasePeekMode,
  type DatabaseRowCreationOptions,
  type DatabaseTemplateRepeat,
  type SubItemViewEdit,
  type DependencyScheduling,
  type RecordPropertyLayoutEdit,
  type DatabasePropertyPlacement,
  type FilterGroup,
  type SortRule,
  type TableGroupingPatch,
  type BoardSettingsEdit,
  type BoardSubgroupMove,
  type GalleryLayoutEdit,
  type CalendarLayoutEdit,
  type TimelineLayoutEdit,
  type ChartLayoutEdit,
  type RollupConfiguration,
  type ViewPropertyEdit,
  type CreatePageInput,
  type CreateReferencedSubpageInput,
  type CreateReferencedPageInput,
  type MoveBlockInput,
  type PropertySchema,
  type PropertyType,
  type RichText,
  type SearchOptions,
  type ViewType
} from '@topia/core'
import type {
  AiCompletionRequest,
  AiConfig,
  CreateWorkspacePayload,
  RemoteServerConfig,
  UploadAssetPayload,
  TextMenuAction,
  TextMenuRequest,
  WindowControlAction,
  WorkspaceEntry,
  WorkspaceStorageType,
  WorkspaceSyncStatus
} from '../shared/ipc'
import {
  getOrCreateDeviceId,
  isCloudSyncDirectory,
  pullWorkspaceFromCloudFolder,
  pushWorkspaceToCloudFolder,
  readCloudManifest
} from './cloud-sync'
import {
  pullWorkspaceFromRemoteServer,
  pushWorkspaceToRemoteServer,
  readRemoteManifest,
  testRemoteServerConnection
} from './remote-sync'
import { createWorkspaceFolderName, getDefaultWorkspacesRootDir, WorkspaceRegistry } from './workspace-registry'
import {
  createPageSnapshot,
  deletePageSnapshot,
  listPageSnapshots,
  maybeAutoSnapshotPage,
  restorePageSnapshot
} from './page-snapshots'
import {
  createStarterCssSnippet,
  getSnippetsDir,
  listCssSnippets,
  setCssSnippetEnabled
} from './css-snippets'
import {
  createStarterPlugin,
  deletePlugin,
  getPluginsDir,
  listPlugins,
  setPluginEnabled,
  setPluginsSafeMode
} from './plugins-manager'
import { fetchAiModels, readAiConfig, runAiCompletion, saveAiConfig, testAiConnection } from './ai-service'
import { checkForAppUpdates } from './update-checker'

protocol.registerSchemesAsPrivileged(WORKSPACE_ASSET_SCHEMES.map(scheme => ({
  scheme,
  privileges: {
    standard: true,
    secure: true,
    corsEnabled: true,
    supportFetchAPI: true,
    stream: true
  }
})))

const aiRequests = new Map<string, AbortController>()
function cancelWorkspaceAi() {
  for (const request of aiRequests.values()) request.abort()
}

let engine: TopiaEngine | null = null
let unsubscribeEngine: (() => void) | null = null
let workspaceRegistry: WorkspaceRegistry | null = null
let mainWindow: BrowserWindow | null = null
let syncWatcher: FSWatcher | null = null
let databaseTemplateTimer: ReturnType<typeof setInterval> | undefined
let cloudPushTimer: ReturnType<typeof setTimeout> | undefined
let cloudPollTimer: ReturnType<typeof setInterval> | undefined
let dirtyForCloudSync = false
let syncInProgress = false
let lastAppliedCloudRevision = 0
let currentSyncStatus: WorkspaceSyncStatus = { enabled: false, state: 'idle' }

function getDeviceId(): string {
  return getOrCreateDeviceId(app.getPath('userData'))
}

function broadcastSyncStatus(next: WorkspaceSyncStatus): WorkspaceSyncStatus {
  currentSyncStatus = next
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('workspaces:syncStatusChanged', next)
    }
  }
  return next
}

function refreshSyncStatusForActiveEntry(): WorkspaceSyncStatus {
  const entry = getWorkspaceRegistry().getActiveEntry()
  if (!entry || entry.storage === 'local') {
    lastAppliedCloudRevision = 0
    return broadcastSyncStatus({ enabled: false, state: 'idle' })
  }
  if (entry.storage === 'server' && entry.remoteServer?.url) {
    return broadcastSyncStatus({
      enabled: true,
      mode: 'server',
      state: 'synced',
      provider: entry.cloudProvider || 'Custom Server',
      serverUrl: entry.remoteServer.url,
      lastSyncedAt: entry.lastSyncedAt
    })
  }
  if (entry.storage === 'cloud' && entry.syncDir) {
    const manifest = readCloudManifest(entry.syncDir)
    lastAppliedCloudRevision = manifest?.revision ?? 0
    return broadcastSyncStatus({
      enabled: true,
      mode: 'cloud',
      state: 'synced',
      provider: entry.cloudProvider || 'Cloud Drive',
      syncDir: entry.syncDir,
      lastSyncedAt: entry.lastSyncedAt ?? manifest?.updatedAt,
      revision: manifest?.revision
    })
  }
  lastAppliedCloudRevision = 0
  return broadcastSyncStatus({ enabled: false, state: 'idle' })
}

async function runCloudPush(): Promise<WorkspaceSyncStatus> {
  const entry = getWorkspaceRegistry().getActiveEntry()
  if (!entry || !engine || entry.storage === 'local') {
    return broadcastSyncStatus({ enabled: false, state: 'idle' })
  }
  const isServer = entry.storage === 'server' && Boolean(entry.remoteServer?.url)
  const isCloud = entry.storage === 'cloud' && Boolean(entry.syncDir)
  if (!isServer && !isCloud) {
    return broadcastSyncStatus({ enabled: false, state: 'idle' })
  }
  if (syncInProgress) return currentSyncStatus
  syncInProgress = true
  broadcastSyncStatus({
    ...currentSyncStatus,
    enabled: true,
    mode: isServer ? 'server' : 'cloud',
    state: 'syncing',
    provider: entry.cloudProvider || (isServer ? 'Custom Server' : 'Cloud Drive'),
    syncDir: entry.syncDir,
    serverUrl: entry.remoteServer?.url,
    error: undefined
  })
  try {
    const manifest = isServer
      ? await pushWorkspaceToRemoteServer(engine, entry.remoteServer!, getDeviceId())
      : pushWorkspaceToCloudFolder(engine, entry.syncDir!, getDeviceId())
    dirtyForCloudSync = false
    lastAppliedCloudRevision = manifest.revision
    getWorkspaceRegistry().upsert({
      path: entry.path,
      name: manifest.workspaceName,
      icon: manifest.workspaceIcon,
      storage: entry.storage,
      syncDir: entry.syncDir,
      cloudProvider: entry.cloudProvider,
      remoteServer: entry.remoteServer,
      lastSyncedAt: manifest.updatedAt,
      activate: false
    })
    return broadcastSyncStatus({
      enabled: true,
      mode: isServer ? 'server' : 'cloud',
      state: 'synced',
      provider: entry.cloudProvider || (isServer ? 'Custom Server' : 'Cloud Drive'),
      syncDir: entry.syncDir,
      serverUrl: entry.remoteServer?.url,
      lastSyncedAt: manifest.updatedAt,
      revision: manifest.revision
    })
  } catch (error) {
    return broadcastSyncStatus({
      enabled: true,
      mode: isServer ? 'server' : 'cloud',
      state: 'error',
      provider: entry.cloudProvider || (isServer ? 'Custom Server' : 'Cloud Drive'),
      syncDir: entry.syncDir,
      serverUrl: entry.remoteServer?.url,
      lastSyncedAt: entry.lastSyncedAt,
      error: error instanceof Error ? error.message : String(error)
    })
  } finally {
    syncInProgress = false
  }
}

async function checkAndPullFromCloud(): Promise<WorkspaceSyncStatus> {
  const entry = getWorkspaceRegistry().getActiveEntry()
  if (!entry || entry.storage === 'local') {
    return currentSyncStatus
  }
  const isServer = entry.storage === 'server' && Boolean(entry.remoteServer?.url)
  const isCloud = entry.storage === 'cloud' && Boolean(entry.syncDir)
  if ((!isServer && !isCloud) || syncInProgress || dirtyForCloudSync) {
    return currentSyncStatus
  }

  let manifest
  try {
    manifest = isServer
      ? await readRemoteManifest(entry.remoteServer!)
      : readCloudManifest(entry.syncDir!)
  } catch {
    return currentSyncStatus
  }

  if (!manifest) return currentSyncStatus
  if (manifest.revision <= lastAppliedCloudRevision || manifest.deviceId === getDeviceId()) {
    return currentSyncStatus
  }

  syncInProgress = true
  broadcastSyncStatus({
    ...currentSyncStatus,
    enabled: true,
    mode: isServer ? 'server' : 'cloud',
    state: 'syncing',
    provider: entry.cloudProvider || (isServer ? 'Custom Server' : 'Cloud Drive'),
    syncDir: entry.syncDir,
    serverUrl: entry.remoteServer?.url,
    error: undefined
  })
  try {
    syncWatcher?.close()
    syncWatcher = null
    unsubscribeEngine?.()
    unsubscribeEngine = null
    cancelWorkspaceAi()
    engine?.close()
    engine = null

    if (isServer) {
      await pullWorkspaceFromRemoteServer(entry.path, entry.remoteServer!)
    } else {
      pullWorkspaceFromCloudFolder(entry.path, entry.syncDir!)
    }

    const nextEngine = new TopiaEngine({ workspaceDir: entry.path })
    engine = nextEngine
    lastAppliedCloudRevision = manifest.revision

    attachEngineSubscriptions(nextEngine)
    startExternalSyncWatcher(nextEngine)
    getWorkspaceRegistry().upsert({
      path: entry.path,
      name: manifest.workspaceName,
      icon: manifest.workspaceIcon,
      storage: entry.storage,
      syncDir: entry.syncDir,
      cloudProvider: entry.cloudProvider,
      remoteServer: entry.remoteServer,
      lastSyncedAt: manifest.updatedAt,
      activate: false
    })

    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('workspace:changed', {
          transactionId: `cloud-pull-${manifest.revision}`,
          author: 'user',
          label: 'Cloud sync pull',
          changed: { block: [], collection: [], collection_view: [], space: [], comment: [] },
          timestamp: Date.now()
        })
      }
    }

    return broadcastSyncStatus({
      enabled: true,
      mode: isServer ? 'server' : 'cloud',
      state: 'synced',
      provider: entry.cloudProvider || (isServer ? 'Custom Server' : 'Cloud Drive'),
      syncDir: entry.syncDir,
      serverUrl: entry.remoteServer?.url,
      lastSyncedAt: manifest.updatedAt,
      revision: manifest.revision
    })
  } catch (error) {
    if (!engine) {
      engine = new TopiaEngine({ workspaceDir: entry.path })
      attachEngineSubscriptions(engine)
      startExternalSyncWatcher(engine)
    }
    return broadcastSyncStatus({
      enabled: true,
      mode: isServer ? 'server' : 'cloud',
      state: 'error',
      provider: entry.cloudProvider || (isServer ? 'Custom Server' : 'Cloud Drive'),
      syncDir: entry.syncDir,
      serverUrl: entry.remoteServer?.url,
      lastSyncedAt: entry.lastSyncedAt,
      error: error instanceof Error ? error.message : String(error)
    })
  } finally {
    syncInProgress = false
  }
}

function scheduleCloudPush(): void {
  const entry = getWorkspaceRegistry().getActiveEntry()
  if (!entry || entry.storage === 'local') return
  if (entry.storage === 'cloud' && !entry.syncDir) return
  if (entry.storage === 'server' && !entry.remoteServer?.url) return
  dirtyForCloudSync = true
  if (cloudPushTimer) clearTimeout(cloudPushTimer)
  cloudPushTimer = setTimeout(() => {
    cloudPushTimer = undefined
    void runCloudPush()
  }, 4000)
}

function getWorkspaceRegistry(): WorkspaceRegistry {
  if (!workspaceRegistry) {
    const defaultDir = getWorkspaceDirOverride() ?? getDefaultWorkspaceDir(homedir())
    workspaceRegistry = new WorkspaceRegistry(app.getPath('userData'), defaultDir)
  }
  return workspaceRegistry
}

function attachEngineSubscriptions(core: TopiaEngine): void {
  unsubscribeEngine?.()
  unsubscribeEngine = core.subscribe((changeEvent) => {
    scheduleCloudPush()
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('workspace:changed', changeEvent)
      }
    }
  })
}

function syncCurrentEngineToRegistry(
  core: TopiaEngine,
  activate = true,
  extra?: {
    storage?: WorkspaceStorageType
    syncDir?: string
    cloudProvider?: string
    remoteServer?: RemoteServerConfig | null
  }
): WorkspaceEntry {
  const snapshot = core.getSnapshot()
  const space = snapshot.spaces[0]
  return getWorkspaceRegistry().upsert({
    path: core.workspaceDir,
    name: space?.name,
    icon: space?.icon,
    storage: extra?.storage,
    syncDir: extra?.syncDir,
    cloudProvider: extra?.cloudProvider,
    remoteServer: extra?.remoteServer,
    activate
  })
}

async function switchActiveWorkspace(
  targetDir: string,
  options?: {
    name?: string
    icon?: string
    storage?: WorkspaceStorageType
    syncDir?: string
    cloudProvider?: string
    remoteServer?: RemoteServerConfig | null
    pullBeforeOpen?: boolean
    pushAfterOpen?: boolean
  }
): Promise<WorkspaceEntry> {
  if (cloudPushTimer) {
    clearTimeout(cloudPushTimer)
    cloudPushTimer = undefined
  }
  if (dirtyForCloudSync) {
    await runCloudPush()
  }

  syncWatcher?.close()
  syncWatcher = null
  unsubscribeEngine?.()
  unsubscribeEngine = null
  cancelWorkspaceAi()
  engine?.close()
  engine = null
  dirtyForCloudSync = false

  if (options?.pullBeforeOpen) {
    if (options.storage === 'server' && options.remoteServer?.url) {
      await pullWorkspaceFromRemoteServer(targetDir, options.remoteServer)
    } else if (options.syncDir) {
      pullWorkspaceFromCloudFolder(targetDir, options.syncDir)
    }
  }

  const nextEngine = new TopiaEngine({ workspaceDir: targetDir })
  engine = nextEngine

  const snapshot = nextEngine.getSnapshot()
  const primarySpace = snapshot.spaces[0]
  if (primarySpace) {
    if (options?.name?.trim()) {
      nextEngine.renameSpace(primarySpace.id, options.name.trim())
    }
    if (options?.icon !== undefined) {
      nextEngine.setSpaceIcon(primarySpace.id, options.icon)
    }
  }

  const entry = syncCurrentEngineToRegistry(nextEngine, true, {
    storage: options?.storage,
    syncDir: options?.syncDir,
    cloudProvider: options?.cloudProvider,
    remoteServer: options?.remoteServer
  })
  attachEngineSubscriptions(nextEngine)
  startExternalSyncWatcher(nextEngine)
  runRepeatingTemplates()
  refreshSyncStatusForActiveEntry()

  if (options?.pushAfterOpen && (entry.storage === 'cloud' || entry.storage === 'server')) {
    await runCloudPush()
  }
  return entry
}

function runRepeatingTemplates(): void {
  try {
    for (const { id, message } of engine?.runDueDatabaseTemplates().failures ?? []) {
      console.error(`Repeating database template ${id}: ${message}`)
    }
  } catch (error) {
    console.error('Could not run repeating database templates', error)
  }
}

function startExternalSyncWatcher(core: TopiaEngine): void {
  if (syncWatcher) return
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  try {
    if (!existsSync(core.workspaceDir)) return
    syncWatcher = watch(core.workspaceDir, (_eventType, filename) => {
      if (filename !== '.sync-trigger') return
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send('workspace:changed', {
              transactionId: `external-${Date.now()}`,
              author: 'mcp',
              label: 'External MCP update',
              changed: { block: [], collection: [], collection_view: [], space: [], comment: [] },
              timestamp: Date.now()
            })
          }
        }
      }, 120)
    })
  } catch {
    // Non-fatal if OS watcher cannot attach
  }
}

function getEngine(): TopiaEngine {
  if (!engine) {
    const registry = getWorkspaceRegistry()
    const workspaceDir = getWorkspaceDirOverride() ?? registry.getActivePath()
    engine = new TopiaEngine({ workspaceDir })
    syncCurrentEngineToRegistry(engine, true)
  }
  return engine
}

const activeEngineProxy = new Proxy({} as TopiaEngine, {
  get(_target, prop) {
    const current = getEngine()
    const value = Reflect.get(current, prop, current)
    return typeof value === 'function' ? value.bind(current) : value
  }
})

function sendShortcutToFocusedWindow(command: string): void {
  const win = BrowserWindow.getFocusedWindow() ?? mainWindow
  if (win && !win.isDestroyed()) {
    win.webContents.send('app:shortcut', command)
  }
}

function setupApplicationMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              {
                label: 'Settings…',
                accelerator: 'CmdOrCtrl+,',
                click: () => sendShortcutToFocusedWindow('open-settings')
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Tab',
          accelerator: 'CmdOrCtrl+T',
          click: () => sendShortcutToFocusedWindow('new-tab')
        },
        {
          label: 'New Page',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendShortcutToFocusedWindow('new-page')
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => sendShortcutToFocusedWindow('close-tab')
        },
        {
          label: 'Reopen Closed Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => sendShortcutToFocusedWindow('reopen-tab')
        },
        { type: 'separator' },
        ...(isMac ? [] : [{ role: 'quit' as const }])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          click: () => sendShortcutToFocusedWindow('workspace-undo')
        },
        {
          label: 'Redo',
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => sendShortcutToFocusedWindow('workspace-redo')
        },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Find in Page…',
          accelerator: 'CmdOrCtrl+F',
          click: () => sendShortcutToFocusedWindow('find-in-page')
        },
        {
          label: 'Quick Search',
          accelerator: 'CmdOrCtrl+P',
          click: () => sendShortcutToFocusedWindow('quick-search')
        },
        {
          label: 'Toggle Sidebar',
          accelerator: 'CmdOrCtrl+\\',
          click: () => sendShortcutToFocusedWindow('toggle-sidebar')
        },
        { type: 'separator' },
        // The renderer gives a selected database range first use of Cmd/Ctrl+R.
        { label: 'Reload', click: () => BrowserWindow.getFocusedWindow()?.reload() },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function openExternalLink(href: unknown): Promise<boolean> {
  const url = externalLinkUrl(href)
  if (!url) return false
  try {
    await shell.openExternal(url)
    return true
  } catch {
    return false
  }
}

function assetByteRange(value: string, size: number): { start: number; end: number } | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value)
  if (!match || (!match[1] && !match[2]) || size === 0) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start <= end) return { start, end }
}

function resolveAssetSource(core: TopiaEngine, sourceUrl: string) {
  const assetId = parseWorkspaceAssetUrl(sourceUrl)
  return assetId ? core.resolveAssetFilePath(assetId) : undefined
}

function registerAssetProtocol(core: TopiaEngine): void {
  const handleAssetRequest = (request: Request): Response => {
    try {
      const resolved = resolveAssetSource(core, request.url)
      if (!resolved) {
        return new Response('Asset not found', { status: 404 })
      }
      const { asset, filePath } = resolved
      const size = asset.size_bytes
      const font = new URL(request.url).searchParams.has('font')
        ? core.listWorkspaceFonts().find(item => item.assetId === asset.id) : undefined
      const pdf = pdfMimeType(asset.filename, asset.mime_type)
      const svg = imageMimeType(asset.filename, asset.mime_type) === SVG_MIME_TYPE
      const headers = new Headers({
        'Content-Type': font?.mimeType ?? (svg ? SVG_MIME_TYPE
          : pdf ?? audioMimeType(asset.filename, asset.mime_type) ?? videoMimeType(asset.filename, asset.mime_type) ?? asset.mime_type),
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable'
      })
      if (svg) {
        headers.set('X-Content-Type-Options', 'nosniff')
        headers.set('Content-Security-Policy', SVG_CONTENT_POLICY)
      }
      const isHtml = asset.mime_type === 'text/html' || /\.html?$/i.test(asset.filename)
      if (font || pdf || isHtml || svg || asset.mime_type.startsWith('image/')) {
        const origin = request.headers.get('Origin')
        const devOrigin = process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : undefined
        if (origin && (origin === 'null' || origin === devOrigin)) {
          headers.set('Access-Control-Allow-Origin', origin)
          headers.set('Vary', 'Origin')
        }
      }
      if (request.method === 'HEAD') return new Response(null, { headers })
      const rangeHeader = request.headers.get('Range')
      const range = rangeHeader ? assetByteRange(rangeHeader, size) : undefined
      if (rangeHeader && !range) {
        headers.set('Content-Range', `bytes */${size}`)
        headers.set('Content-Length', '0')
        return new Response(null, { status: 416, headers })
      }
      if (range) {
        headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
        headers.set('Content-Length', String(range.end - range.start + 1))
      }
      const stream = Readable.toWeb(createReadStream(filePath, range)) as ReadableStream
      return new Response(stream, { status: range ? 206 : 200, headers })
    } catch {
      return new Response('Invalid asset request', { status: 400 })
    }
  }
  for (const scheme of WORKSPACE_ASSET_SCHEMES) protocol.handle(scheme, handleAssetRequest)
}

function registerIpcHandlers(core: TopiaEngine): void {
  registerWebSharing(getEngine)
  ipcMain.handle('workspace:snapshot', () => core.getSnapshot())
  ipcMain.handle('workspaces:list', () => getWorkspaceRegistry().list())
  ipcMain.handle('workspaces:pickFolder', async (_e, defaultPath?: string) => {
    const result = await dialog.showOpenDialog({
      ...(defaultPath && existsSync(defaultPath) ? { defaultPath } : {}),
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose workspace folder'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
  ipcMain.handle('workspaces:create', async (_e, input: CreateWorkspacePayload) => {
    const name = input.name?.trim()
    if (!name) throw new Error('Workspace name is required')

    if (input.storage === 'server') {
      const serverUrl = input.remoteServer?.url?.trim()
      if (!serverUrl) throw new Error('Server URL is required')
      const config: RemoteServerConfig = {
        url: serverUrl,
        username: input.remoteServer?.username?.trim() || undefined,
        password: input.remoteServer?.password || undefined
      }
      const existingRemote = await readRemoteManifest(config).catch(() => null)
      const localRoot = getDefaultWorkspacesRootDir()
      const localFolder = createWorkspaceFolderName(name, localRoot)
      const localTargetDir = join(localRoot, localFolder)
      let hostLabel = 'Custom Server'
      try {
        hostLabel = new URL(serverUrl).host
      } catch {
        // fallback label
      }
      return switchActiveWorkspace(localTargetDir, {
        name: existingRemote ? undefined : name,
        icon: existingRemote ? undefined : input.icon,
        storage: 'server',
        cloudProvider: input.cloudProvider || hostLabel,
        remoteServer: config,
        pullBeforeOpen: Boolean(existingRemote),
        pushAfterOpen: !existingRemote
      })
    }

    if (input.storage === 'cloud') {
      const chosenSyncBase = input.syncDir?.trim()
      if (!chosenSyncBase) throw new Error('Cloud sync folder is required')

      const localRoot = getDefaultWorkspacesRootDir()
      const localFolder = createWorkspaceFolderName(name, localRoot)
      const localTargetDir = join(localRoot, localFolder)

      const isExistingCloud = isCloudSyncDirectory(chosenSyncBase)
      const remoteSyncDir = isExistingCloud
        ? chosenSyncBase
        : join(chosenSyncBase, createWorkspaceFolderName(name, chosenSyncBase))

      return switchActiveWorkspace(localTargetDir, {
        name: isExistingCloud ? undefined : name,
        icon: isExistingCloud ? undefined : input.icon,
        storage: 'cloud',
        syncDir: remoteSyncDir,
        cloudProvider: input.cloudProvider || 'OneDrive',
        pullBeforeOpen: isExistingCloud,
        pushAfterOpen: !isExistingCloud
      })
    }

    const baseDir = input.directory?.trim() || getDefaultWorkspacesRootDir()
    const folderName = createWorkspaceFolderName(name, baseDir)
    const targetDir = join(baseDir, folderName)
    return switchActiveWorkspace(targetDir, { name, icon: input.icon, storage: 'local' })
  })
  ipcMain.handle('workspaces:openFolder', async (_e, directory?: string) => {
    let targetDir = directory?.trim()
    if (!targetDir) {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
        title: '打开本地或云盘同步工作区目录'
      })
      if (result.canceled || result.filePaths.length === 0) return null
      targetDir = result.filePaths[0]
    }

    if (isCloudSyncDirectory(targetDir)) {
      const existing = getWorkspaceRegistry().findBySyncDir(targetDir)
      if (existing) {
        return switchActiveWorkspace(existing.path, {
          storage: 'cloud',
          syncDir: targetDir,
          cloudProvider: existing.cloudProvider || 'OneDrive',
          pullBeforeOpen: true
        })
      }
      const manifest = readCloudManifest(targetDir)
      const localRoot = getDefaultWorkspacesRootDir()
      const localFolder = createWorkspaceFolderName(manifest?.workspaceName || 'cloud-workspace', localRoot)
      const localTargetDir = join(localRoot, localFolder)
      const inferredProvider = /onedrive/i.test(targetDir)
        ? 'OneDrive'
        : /icloud|CloudDocs/i.test(targetDir)
          ? 'iCloud Drive'
          : /dropbox/i.test(targetDir)
            ? 'Dropbox'
            : '云盘同步'
      return switchActiveWorkspace(localTargetDir, {
        storage: 'cloud',
        syncDir: targetDir,
        cloudProvider: inferredProvider,
        pullBeforeOpen: true
      })
    }

    return switchActiveWorkspace(targetDir)
  })
  ipcMain.handle('workspaces:switch', async (_e, workspacePath: string) => {
    const existing = getWorkspaceRegistry()
      .list()
      .workspaces.find((item) => item.path === workspacePath)
    const shouldPullCloud = Boolean(
      existing?.storage === 'cloud' && existing.syncDir && isCloudSyncDirectory(existing.syncDir)
    )
    const shouldPullServer = Boolean(existing?.storage === 'server' && existing.remoteServer?.url)
    return switchActiveWorkspace(workspacePath, {
      storage: existing?.storage,
      syncDir: existing?.syncDir,
      cloudProvider: existing?.cloudProvider,
      remoteServer: existing?.remoteServer,
      pullBeforeOpen: shouldPullCloud || shouldPullServer
    })
  })
  ipcMain.handle('workspaces:remove', (_e, workspacePath: string) => {
    getWorkspaceRegistry().remove(workspacePath)
  })
  ipcMain.handle('workspaces:testServer', (_e, config: RemoteServerConfig) => testRemoteServerConnection(config))
  ipcMain.handle('workspaces:syncStatus', () => currentSyncStatus)
  ipcMain.handle(
    'workspaces:enableServerSync',
    async (_e, input: { remoteServer: RemoteServerConfig; provider?: string }) => {
      const currentEngine = getEngine()
      const entry = getWorkspaceRegistry().getActiveEntry()
      const url = input.remoteServer?.url?.trim()
      if (!url) throw new Error('Server URL is required')

      const snapshot = currentEngine.getSnapshot()
      const workspaceName = snapshot.spaces[0]?.name || entry?.name || 'Topia'
      let hostLabel = 'Custom Server'
      try {
        hostLabel = new URL(url).host
      } catch {
        // fallback
      }

      getWorkspaceRegistry().upsert({
        path: currentEngine.workspaceDir,
        name: workspaceName,
        icon: snapshot.spaces[0]?.icon ?? entry?.icon,
        storage: 'server',
        syncDir: '',
        cloudProvider: input.provider?.trim() || hostLabel,
        remoteServer: {
          url,
          username: input.remoteServer.username?.trim() || undefined,
          password: input.remoteServer.password || undefined
        },
        activate: true
      })

      return runCloudPush()
    }
  )
  ipcMain.handle(
    'workspaces:enableCloudSync',
    async (_e, input: { syncDir: string; cloudProvider?: string; appendWorkspaceFolder?: boolean }) => {
      const currentEngine = getEngine()
      const entry = getWorkspaceRegistry().getActiveEntry()
      const base = input.syncDir?.trim()
      if (!base) throw new Error('Cloud sync folder is required')

      const snapshot = currentEngine.getSnapshot()
      const workspaceName = snapshot.spaces[0]?.name || entry?.name || 'Topia'
      const targetSyncDir =
        input.appendWorkspaceFolder && !isCloudSyncDirectory(base)
          ? join(base, createWorkspaceFolderName(workspaceName, base))
          : base

      const provider =
        input.cloudProvider?.trim() ||
        (/onedrive/i.test(targetSyncDir)
          ? 'OneDrive'
          : /icloud|CloudDocs/i.test(targetSyncDir)
            ? 'iCloud Drive'
            : /dropbox/i.test(targetSyncDir)
              ? 'Dropbox'
              : 'Cloud Drive')

      getWorkspaceRegistry().upsert({
        path: currentEngine.workspaceDir,
        name: workspaceName,
        icon: snapshot.spaces[0]?.icon ?? entry?.icon,
        storage: 'cloud',
        syncDir: targetSyncDir,
        cloudProvider: provider,
        remoteServer: null,
        activate: true
      })

      return runCloudPush()
    }
  )
  ipcMain.handle('workspaces:disableCloudSync', () => {
    if (cloudPushTimer) {
      clearTimeout(cloudPushTimer)
      cloudPushTimer = undefined
    }
    dirtyForCloudSync = false
    const currentEngine = getEngine()
    const entry = getWorkspaceRegistry().getActiveEntry()
    getWorkspaceRegistry().upsert({
      path: currentEngine.workspaceDir,
      name: entry?.name,
      icon: entry?.icon,
      storage: 'local',
      syncDir: '',
      cloudProvider: undefined,
      remoteServer: null,
      activate: true
    })
    return refreshSyncStatusForActiveEntry()
  })
  ipcMain.handle('workspaces:syncNow', async () => {
    const entry = getWorkspaceRegistry().getActiveEntry()
    if (!entry || entry.storage === 'local') {
      return currentSyncStatus
    }
    if (entry.storage === 'server' && entry.remoteServer?.url) {
      const manifest = await readRemoteManifest(entry.remoteServer).catch(() => null)
      if (!dirtyForCloudSync && manifest && manifest.revision > lastAppliedCloudRevision && manifest.deviceId !== getDeviceId()) {
        return checkAndPullFromCloud()
      }
      return runCloudPush()
    }
    if (entry.storage === 'cloud' && entry.syncDir) {
      const manifest = readCloudManifest(entry.syncDir)
      if (!dirtyForCloudSync && manifest && manifest.revision > lastAppliedCloudRevision && manifest.deviceId !== getDeviceId()) {
        return checkAndPullFromCloud()
      }
      return runCloudPush()
    }
    return currentSyncStatus
  })
  ipcMain.handle('workspace:rename', (_e, spaceId: string, name: string) => {
    const result = core.renameSpace(spaceId, name)
    syncCurrentEngineToRegistry(getEngine(), false)
    return result
  })
  ipcMain.handle('workspace:setIcon', (_e, spaceId: string, icon: string) => {
    const result = core.setSpaceIcon(spaceId, icon)
    syncCurrentEngineToRegistry(getEngine(), false)
    return result
  })
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('workspace:pageTree', (_e, spaceId?: string) => core.getPageTree(spaceId))
  ipcMain.handle('workspace:trash', () => core.getTrashedPages())
  ipcMain.handle('workspace:emptyTrash', () => core.emptyTrash())

  ipcMain.handle('block:get', (_e, id: string) => core.getBlock(id))
  ipcMain.handle('block:subtree', (_e, rootId: string, scope?: 'page') => core.getBlockSubtree(rootId, scope))
  ipcMain.handle('block:breadcrumbs', (_e, pageId: string) => core.getBreadcrumbs(pageId))
  ipcMain.handle('block:backlinks', (_e, pageId: string) => core.getBacklinks(pageId))
  ipcMain.handle('block:resolveWorkspaceLink', (_e, href: string) => core.resolveWorkspaceLink(href))
  ipcMain.handle('page:tabMetadata', (_e, pageIds: string[]) => core.getTabPageMetadata(pageIds))

  ipcMain.handle('page:create', (_e, input: CreatePageInput) => core.createPage(input))
  ipcMain.handle('page:createReferencedSubpage', (_e, input: CreateReferencedSubpageInput) => core.createReferencedSubpage(input))
  ipcMain.handle('page:createReferencedPage', (_e, input: CreateReferencedPageInput) => core.createReferencedPage(input))
  ipcMain.handle('page:searchCreationLocations', (_e, query: string) => core.searchPageCreationLocations(query))
  ipcMain.handle('block:convertSimpleTableToDatabase', (_e, tableId: string) => core.convertSimpleTableToDatabase(tableId))
  ipcMain.handle('block:createSimpleTable', (_e, input: CreateSimpleTableInput) => core.createSimpleTable(input))
  ipcMain.handle('block:editSimpleTable', (_e, tableId: string, edit: SimpleTableEdit) => core.editSimpleTable(tableId, edit))
  ipcMain.handle('block:create', (_e, input: CreateBlockInput) => core.createBlock(input))
  ipcMain.handle('block:updateProps', (_e, blockId: string, patch: BlockProperties) =>
    core.updateBlockProperties(blockId, patch)
  )
  ipcMain.handle('block:updateFormat', (_e, blockId: string, patch: BlockFormat) =>
    core.updateBlockFormat(blockId, patch)
  )
  ipcMain.handle('block:applySlashFormat', (_e, input: SlashBlockFormatInput) => core.applySlashBlockFormat(input))
  ipcMain.handle('block:insertTypedDivider', (_e, id: string) => core.insertTypedDivider(id))
  ipcMain.handle('block:convertLiteralToggle', (_event, id: string) => core.convertLiteralToggle(id))
  ipcMain.handle('block:turnManyInto', (_event, ids: string[], type: BlockType) => core.turnBlocksInto(ids, type))
  ipcMain.handle('block:turnInto', (_e, blockId: string, newType: BlockType, title?: RichText, listFormat?: 'letters') =>
    core.turnBlockInto(blockId, newType, 'user', title, listFormat)
  )
  ipcMain.handle('block:ensureToggleChild', (_e, id: string) => core.ensureToggleChild(id))
  ipcMain.handle('block:split', (_e, blockId: string, before: RichText, after: RichText, toggleExpanded?: boolean) =>
    core.splitBlock(blockId, before, after, undefined, 'user', toggleExpanded)
  )
  ipcMain.handle('block:formatTextRanges', (_e, ranges: TextFormatRange[], mark: TextFormatMark, mode: TextFormatMode) =>
    core.formatTextRanges(ranges, mark, mode)
  )
  ipcMain.handle('block:replaceRange', (_e, ids: string[], start: number, end: number, inserted: string | ClipboardParagraph[]) =>
    core.replaceTextRange(ids, start, end, inserted)
  )
  ipcMain.handle('block:merge', (_e, sourceId: string, targetId: string, merged: RichText) =>
    core.mergeBlocks(sourceId, targetId, merged)
  )
  ipcMain.handle('block:duplicateAt', (_e, id: string, target: string, zone: BlockDropPlacement) =>
    core.duplicateBlockAt(id, target, zone)
  )
  ipcMain.handle('block:editSelection', (_e, pageId: string, ids: string[], command: BlockSelectionCommand, revealed?: string[]) =>
    core.editSelectedBlocks(pageId, ids, command, revealed))
  ipcMain.handle('block:duplicate', (_e, blockId: string) => core.duplicateBlock(blockId))
  ipcMain.handle('block:indent', (_e, blockId: string) => core.indentBlock(blockId))
  ipcMain.handle('block:outdent', (_e, blockId: string) => core.outdentBlock(blockId))
  ipcMain.handle(
    'block:wrapColumns',
    (_e, targetBlockId: string, draggedBlockId: string, side: 'left' | 'right') =>
      core.wrapBlocksInColumns(targetBlockId, draggedBlockId, side)
  )
  ipcMain.handle(
    'block:createSyncedRef',
    (_e, sourceSyncedBlockId: string, parentId: string, afterId?: string) =>
      core.createSyncedReference(sourceSyncedBlockId, parentId, afterId)
  )
  ipcMain.handle('block:copySyncedLink', (_e, id: string) => clipboard.writeText(core.getSyncedClipboardLink(id)))
  ipcMain.handle('block:pasteSyncedLink', (_e, link: string, pageId: string, afterId?: string) =>
    core.pasteSyncedClipboardLink(link, pageId, afterId)
  )
  ipcMain.handle('comments:list', (_e, blockId: string) => core.listComments(blockId))
  ipcMain.handle('comments:add', (_e, blockId: string, text: string) =>
    core.addComment(blockId, text)
  )
  ipcMain.handle('comments:resolve', (_e, commentId: string, resolved: boolean) =>
    core.resolveComment(commentId, resolved)
  )
  ipcMain.handle('db:create', (_e, input: CreateDatabaseInput) => core.createDatabase(input))
  ipcMain.handle(
    'db:createLinked',
    (_e, collectionId: string, parentId: string, afterId?: string) =>
      core.createLinkedDatabaseView(collectionId, parentId, afterId)
  )
  ipcMain.handle('db:listLinkedSources', () => core.listLinkedDatabaseSources())
  ipcMain.handle('db:previewRowMove', (_e, sourceId: string, rowIds: string[], destinationId: string) =>
    core.previewDatabaseRowMove(sourceId, rowIds, destinationId))
  ipcMain.handle('db:moveRows', (_e, sourceId: string, rowIds: string[], destinationId: string, token: string) =>
    core.moveDatabaseRows(sourceId, rowIds, destinationId, token))
  ipcMain.handle('db:copyViewLink', (_e, viewBlockId: string, viewId: string) =>
    clipboard.writeText(core.getDatabaseViewClipboardLink(viewBlockId, viewId)))
  ipcMain.handle('db:setViewSidebarPin', (_e, blockId: string, viewId: string, pinned: boolean) =>
    core.setDatabaseViewSidebarPin(blockId, viewId, pinned))
  ipcMain.handle('db:pasteViewLink', (_e, link: string, pageId: string, placement?: DatabaseViewPastePlacement) =>
    core.pasteDatabaseViewClipboardLink(link, pageId, placement))
  ipcMain.handle('db:insertLinked', (_e, input: InsertLinkedDatabaseInput) => core.insertLinkedDatabaseView(input))
  ipcMain.handle('db:list', () => core.listCollections())
  ipcMain.handle('db:bundle', (_e, collectionId: string, viewIds?: string[], viewBlockId?: string) =>
    core.getDatabaseBundle(collectionId, viewIds, viewBlockId)
  )
  ipcMain.handle(
    'db:updateCollection',
    (
      _e,
      collectionId: string,
      patch: Partial<Pick<CollectionRecord, 'name' | 'description' | 'icon' | 'schema'>>
    ) => core.updateCollection(collectionId, patch)
  )
  ipcMain.handle('db:renameProperty', (_e, collectionId: string, propertyId: string, name: string, expectedName: string) =>
    core.renameDatabaseProperty(collectionId, propertyId, name, expectedName)
  )
  ipcMain.handle('db:setDefaultTemplate', (_e, collectionId: string, viewId: string | null, templateId?: string | null) =>
    core.setDatabaseDefaultTemplate(collectionId, viewId, templateId)
  )
  ipcMain.handle('db:setSubItems', (_e, collectionId: string, enabled: boolean) => core.setDatabaseSubItems(collectionId, enabled))
  ipcMain.handle('db:setDependencies', (_e, collectionId: string, enabled: boolean) => core.setDatabaseDependencies(collectionId, enabled))
  ipcMain.handle('db:scheduleDependencies', (_e, collectionId: string, settings: DependencyScheduling) =>
    core.updateDatabaseDependencyScheduling(collectionId, settings))
  ipcMain.handle('db:updateSubItemView', (_e, viewId: string, edit: SubItemViewEdit) => core.updateDatabaseSubItemView(viewId, edit))
  ipcMain.handle('db:createRowForView', (_e, viewId: string, options?: DatabaseRowCreationOptions) =>
    core.createDatabaseRowForView(viewId, options)
  )
  ipcMain.handle('db:createTemplate', (_e, collectionId: string) => core.createDatabaseTemplate(collectionId))
  ipcMain.handle('db:duplicateTemplate', (_e, collectionId: string, templateId: string) =>
    core.duplicateDatabaseTemplate(collectionId, templateId))
  ipcMain.handle('db:trashTemplate', (_e, collectionId: string, templateId: string) =>
    core.trashDatabaseTemplate(collectionId, templateId))
  ipcMain.handle('db:setTemplateRepeat', (_e, collectionId: string, templateId: string, repeat: DatabaseTemplateRepeat | null) => {
    core.setDatabaseTemplateRepeat(collectionId, templateId, repeat)
    if (repeat) runRepeatingTemplates()
  })
  ipcMain.handle('db:applyTemplateToRow', (_e, rowId: string, templateId: string) =>
    core.applyDatabaseTemplateToRow(rowId, templateId)
  )
  ipcMain.handle('db:createRowFromTemplate', (_e, collectionId: string, templateId: string) =>
    core.createDatabaseRowFromTemplate(collectionId, templateId)
  )
  ipcMain.handle(
    'db:createRow',
    (_e, collectionId: string, initialProps?: BlockProperties, title?: string) =>
      core.createDatabaseRow(collectionId, initialProps, title)
  )
  ipcMain.handle(
    'db:updateRowProp',
    (_e, rowBlockId: string, propertyId: string, value: unknown) =>
      core.updateDatabaseRowProperty(rowBlockId, propertyId, value)
  )
  ipcMain.handle('db:deleteRows', (_e, collectionId: string, rowIds: string[]) =>
    core.deleteDatabaseRows(collectionId, rowIds)
  )
  ipcMain.handle('db:setRelationLink', (_e, rowId: string, propId: string, targetId: string, linked: boolean) =>
    core.setDatabaseRelationLink(rowId, propId, targetId, linked)
  )
  ipcMain.handle('db:updateFormula', (_e, collectionId: string, propertyId: string, expression: string, expected: string) =>
    core.updateDatabaseFormula(collectionId, propertyId, expression, expected)
  )
  ipcMain.handle('db:setButton', (_e, collectionId: string, propertyId: string, config: DatabaseButtonConfig, expected?: DatabaseButtonConfig) =>
    core.setDatabaseButton(collectionId, propertyId, config, expected)
  )
  ipcMain.handle('db:runButton', (_e, collectionId: string, rowId: string, propertyId: string, expected: DatabaseButtonConfig, confirmed?: boolean) =>
    core.runDatabaseButton(collectionId, rowId, propertyId, expected, confirmed)
  )
  ipcMain.handle('db:updateRollup', (_e, collectionId: string, propId: string, configuration: RollupConfiguration, expected?: RollupConfiguration) =>
    core.updateDatabaseRollup(collectionId, propId, configuration, expected)
  )
  ipcMain.handle('db:updateRowProperties', (_e, collectionId: string, changes: DatabaseCellChange[], createRowIds?: string[], options?: DatabaseCellUpdateOptions) =>
    core.updateDatabaseRowProperties(collectionId, changes, createRowIds, options)
  )
  ipcMain.handle('db:duplicateRows', (_e, collectionId: string, rowIds: string[], viewId?: string) =>
    core.duplicateDatabaseRows(collectionId, rowIds, viewId)
  )
  ipcMain.handle('db:moveTableRow', (_e, viewId: string, rowId: string, targetId: string, side: 'before' | 'after') =>
    core.moveTableRow(viewId, rowId, targetId, side)
  )
  ipcMain.handle('db:moveGalleryCard', (_e, viewId: string, rowId: string, targetId: string, side: 'before' | 'after') =>
    core.moveGalleryCard(viewId, rowId, targetId, side)
  )
  ipcMain.handle('db:getGalleryContentPreviews', (_e, viewId: string, ids: string[]) =>
    core.getGalleryContentPreviews(viewId, ids)
  )
  ipcMain.handle('db:updateGalleryLayout', (_e, viewId: string, edit: GalleryLayoutEdit) =>
    core.updateGalleryLayout(viewId, edit)
  )
  ipcMain.handle('db:updateCalendarLayout', (_e, viewId: string, edit: CalendarLayoutEdit) =>
    core.updateCalendarLayout(viewId, edit)
  )
  ipcMain.handle('db:updateTimelineLayout', (_e, viewId: string, edit: TimelineLayoutEdit) =>
    core.updateTimelineLayout(viewId, edit)
  )
  ipcMain.handle('db:updateChartLayout', (_e, viewId: string, edit: ChartLayoutEdit) => core.updateChartLayout(viewId, edit))
  ipcMain.handle('db:moveBoardRow', (_e, viewId: string, rowId: string, group: string | null, beforeId: string | null, expectedPropertyId?: string | null, sourceGroup?: string | null, subgroup?: BoardSubgroupMove) =>
    core.moveBoardRow(viewId, rowId, group, beforeId, expectedPropertyId, sourceGroup, subgroup)
  )
  ipcMain.handle('db:createAndSelectOption', (_e, collectionId: string, propertyId: string, rowId: string, name: string) =>
    core.createAndSelectDatabaseOption(collectionId, propertyId, rowId, name)
  )
  ipcMain.handle('db:createOption', (_e, collectionId: string, propertyId: string, name: string) =>
    core.createDatabaseOption(collectionId, propertyId, name)
  )
  ipcMain.handle('db:updateOption', (_e, collectionId: string, propertyId: string, optionId: string, edit: DatabaseOptionEdit) =>
    core.updateDatabaseOption(collectionId, propertyId, optionId, edit)
  )
  ipcMain.handle('db:addProp', (_e, collectionId: string, prop: PropertySchema, placement?: DatabasePropertyPlacement) => {
    if (prop.type === 'rollup') return core.createDatabaseRollup(collectionId, prop, placement)
    if (prop.type === 'formula') return core.createDatabaseFormula(collectionId, prop, placement)
    return core.addDatabaseProperty(collectionId, prop, undefined, placement)
  })
  ipcMain.handle(
    'db:createRelationProp',
    (
      _e,
      sourceCollectionId: string,
      targetCollectionId: string,
      name: string,
      dualProperty?: boolean,
      placement?: DatabasePropertyPlacement
    ) => core.createRelationProperty(sourceCollectionId, targetCollectionId, name, dualProperty, undefined, placement)
  )
  ipcMain.handle('db:previewPropertyConversion', (_e, collectionId: string, propertyId: string, targetType: PropertyType) =>
    core.previewDatabasePropertyConversion(collectionId, propertyId, targetType)
  )
  ipcMain.handle('db:convertProperty', (_e, collectionId: string, propertyId: string, targetType: PropertyType, allowLoss = false, expectedLossToken?: string) => {
    core.convertDatabaseProperty(collectionId, propertyId, targetType, allowLoss === true, expectedLossToken)
  })
  ipcMain.handle('db:duplicateProp', (_e, collectionId: string, propertyId: string, viewId?: string) =>
    core.duplicateDatabaseProperty(collectionId, propertyId, viewId)
  )
  ipcMain.handle('db:updateRecordPropertyLayout', (_e, collectionId: string, edit: RecordPropertyLayoutEdit) =>
    core.updateRecordPropertyLayout(collectionId, edit)
  )
  ipcMain.handle('db:deleteProp', (_e, collectionId: string, propertyId: string) =>
    core.deleteDatabaseProperty(collectionId, propertyId)
  )
  ipcMain.handle('db:setDatabaseViewPeekMode', (_e, viewId: string, mode: DatabasePeekMode) =>
    core.setDatabaseViewPeekMode(viewId, mode)
  )
  ipcMain.handle('db:setTableFrozenColumn', (_e, viewId: string, propertyId: string | null) =>
    core.setTableFrozenColumn(viewId, propertyId)
  )
  ipcMain.handle('db:updateTableGrouping', (_e, viewId: string, patch: TableGroupingPatch) =>
    core.updateTableGrouping(viewId, patch)
  )
  ipcMain.handle('db:updateBoardSettings', (_e, viewId: string, edit: BoardSettingsEdit) =>
    core.updateBoardSettings(viewId, edit)
  )
  ipcMain.handle('db:updateDatabaseViewPropertyLayout', (_e, viewId: string, edit: ViewPropertyEdit) =>
    core.updateDatabaseViewPropertyLayout(viewId, edit)
  )
  ipcMain.handle('db:updateViewAggregation', (_e, viewId: string, propertyId: string, aggregation: string, expected: string) =>
    core.updateDatabaseViewAggregation(viewId, propertyId, aggregation, expected)
  )
  ipcMain.handle('db:updateViewSorts', (_e, viewId: string, sorts: SortRule[], expected: SortRule[]) =>
    core.updateDatabaseViewSorts(viewId, sorts, expected)
  )
  ipcMain.handle('db:updateViewFilter', (_e, viewId: string, filter: FilterGroup | null, expected: FilterGroup | null) =>
    core.updateDatabaseViewFilter(viewId, filter, expected)
  )
  ipcMain.handle('db:updateViewColors', (_e, viewId: string, rules: DatabaseColorRule[], expected: DatabaseColorRule[]) =>
    core.updateDatabaseViewColors(viewId, rules, expected)
  )
  ipcMain.handle('db:updateForm', (_e, viewId: string, settings: DatabaseFormSettings, expected: DatabaseFormSettings,
    additions?: DatabaseFormPropertyInput[]) => core.updateDatabaseForm(viewId, settings, expected, additions)
  )
  ipcMain.handle('db:submitForm', (_e, viewId: string, answers: Record<string, unknown>, expected: DatabaseFormSettings,
    attachments?: Record<string, DatabaseAttachmentInput[]>) => core.submitDatabaseForm(viewId, answers, expected, attachments)
  )
  ipcMain.handle('db:setAttachments', (_e, rowId: string, propertyId: string, expected: string[], inputs: DatabaseAttachmentInput[]) =>
    core.setDatabaseAttachments(rowId, propertyId, expected, inputs)
  )
  ipcMain.handle('db:ensureViewDateProperty', (_e, viewId: string, chosenPropertyId?: string) =>
    core.ensureDatabaseViewDateProperty(viewId, chosenPropertyId)
  )
  ipcMain.handle(
    'db:createView',
    (_e, collectionId: string, viewBlockId: string, name: string, type: ViewType) =>
      core.createDatabaseView(collectionId, viewBlockId, name, type)
  )
  ipcMain.handle(
    'db:updateView',
    (
      _e,
      viewId: string,
      patch: Partial<Pick<CollectionViewRecord, 'name' | 'type' | 'query' | 'format'>>
    ) => core.updateDatabaseView(viewId, patch)
  )
  ipcMain.handle('db:moveView', (_e, viewBlockId: string, viewId: string, targetId: string, side: 'before' | 'after') =>
    core.moveDatabaseView(viewBlockId, viewId, targetId, side)
  )
  ipcMain.handle('db:duplicateView', (_e, viewBlockId: string, viewId: string) =>
    core.duplicateDatabaseView(viewBlockId, viewId)
  )
  ipcMain.handle('db:deleteView', (_e, viewBlockId: string, viewId: string) =>
    core.deleteDatabaseView(viewBlockId, viewId)
  )
  ipcMain.handle('block:move', (_e, input: MoveBlockInput) => core.moveBlock(input))
  ipcMain.handle('block:trash', (_e, blockId: string) => core.trashBlock(blockId))
  ipcMain.handle('block:trashCopied', (_e, ids: string[], snapshot: BlockRecord[]) => core.trashCopiedBlocks(ids, snapshot))
  ipcMain.handle('block:batchTrash', (_e, blockIds: string[]) => core.batchTrashBlocks(blockIds))
  ipcMain.handle('block:restore', (_e, blockId: string) => core.restoreBlock(blockId))
  ipcMain.handle('block:deletePermanent', (_e, blockId: string) =>
    core.permanentlyDeleteBlock(blockId, 'user', true)
  )
  ipcMain.handle('page:toggleFavorite', (_e, pageId: string) => core.toggleFavorite(pageId))

  ipcMain.handle('search:visit', (_e, pageId: string) => core.recordPageVisit(pageId))
  ipcMain.handle('search:query', (_e, query: string, limit?: number, options?: SearchOptions) => core.search(query, limit, options))
  ipcMain.handle('tx:undo', () => core.undo())
  ipcMain.handle('tx:redo', () => core.redo())
  ipcMain.handle('tx:recent', (_e, limit?: number) => core.getRecentTransactions(limit))

  ipcMain.handle('asset:upload', (_e, payload: UploadAssetPayload) =>
    core.putAsset({
      filename: payload.filename,
      mimeType: imageMimeType(payload.filename, payload.mimeType) === SVG_MIME_TYPE ? SVG_MIME_TYPE : payload.mimeType,
      data: payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes)
    })
  )
  ipcMain.handle('link:openExternal', (_e, href: unknown) => openExternalLink(href))
  ipcMain.handle('asset:replaceBlock', (_e, blockId: string, expectedSource: string, payload: UploadAssetPayload) =>
    core.replaceBlockAttachment(blockId, expectedSource, {
      filename: payload.filename,
      mimeType: payload.mimeType,
      data: new Uint8Array(payload.bytes)
    })
  )
  ipcMain.handle('asset:open', async (_e, sourceUrl: string) => {
    try {
      const resolved = resolveAssetSource(core, sourceUrl)
      if (!resolved) return false
      const errMsg = await shell.openPath(resolved.filePath)
      return errMsg === ''
    } catch {
      return false
    }
  })
  ipcMain.handle('asset:download', async (event, sourceUrl: string) => {
    const resolved = resolveAssetSource(core, sourceUrl)
    if (!resolved) throw new Error('找不到此附件')
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    const filename = resolved.asset.filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
    const picked = await dialog.showSaveDialog(win ?? undefined!, {
      title: '保存附件',
      defaultPath: join(app.getPath('downloads'), filename && !/^\.+$/.test(filename) ? filename : '附件')
    })
    if (picked.canceled || !picked.filePath) return false
    await copyFile(resolved.filePath, picked.filePath)
    return true
  })
  ipcMain.handle('clipboard:copyImageAt', ({ sender }, x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('无效的图片位置')
    const zoom = sender.getZoomFactor()
    sender.copyImageAt(Math.round(x * zoom), Math.round(y * zoom))
  })
  ipcMain.handle('clipboard:copyImage', (_event, png: Uint8Array) => {
    if (!ArrayBuffer.isView(png) || png.byteLength > 128 * 1024 * 1024) throw new Error('图片过大，无法复制到剪贴板')
    const bytes = Buffer.from(png.buffer, png.byteOffset, png.byteLength)
    // The renderer supplies PNG bytes. Check the format and dimensions before decoding.
    if (bytes.length < 24 || bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an || bytes.toString('ascii', 12, 16) !== 'IHDR') {
      throw new Error('无法复制图片')
    }
    const width = bytes.readUInt32BE(16)
    const height = bytes.readUInt32BE(20)
    if (!width || !height || width * height > MAX_CLIPBOARD_IMAGE_PIXELS) throw new Error('图片过大，无法复制到剪贴板')
    return clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(bytes)], { type: 'image/png' }) })])
  })

  ipcMain.handle('io:importWorkspace', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    const picked = await dialog.showOpenDialog(win ?? undefined!, {
      title: '选择包含 Markdown 或 CSV 文件的目录',
      properties: ['openDirectory']
    })
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true }
    }
    const report = importWorkspaceDirectory(core, picked.filePaths[0])
    return { canceled: false, report }
  })

  ipcMain.handle('io:exportWorkspace', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    const picked = await dialog.showOpenDialog(win ?? undefined!, {
      title: '选择 Markdown 导出目标文件夹',
      properties: ['openDirectory', 'createDirectory']
    })
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true }
    }
    const result = exportWorkspaceToDirectory(core, picked.filePaths[0])
    return { canceled: false, result }
  })

  ipcMain.handle(
    'io:exportPageMarkdown',
    async (event, pageId: string, defaultFilename?: string) => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
      const safeName = (defaultFilename || 'page').replace(/[\\/:*?"<>|]/g, '_')
      const picked = await dialog.showSaveDialog(win ?? undefined!, {
        title: '导出页面为 Markdown',
        defaultPath: `${safeName}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }]
      })
      if (picked.canceled || !picked.filePath) {
        return { canceled: true }
      }
      const md = exportPageToMarkdown(core, pageId)
      writeFileSync(picked.filePath, md, 'utf8')
      return { canceled: false, filePath: picked.filePath }
    }
  )

  ipcMain.handle('io:createBackup', () => createWorkspaceBackup(core))
  ipcMain.handle('page:history', (_e, pageId: string, limit?: number) =>
    core.getPageHistory(pageId, limit)
  )
  ipcMain.handle('page:listSnapshots', (_e, pageId: string) => {
    maybeAutoSnapshotPage(getEngine(), pageId)
    return listPageSnapshots(getEngine(), pageId)
  })
  ipcMain.handle('page:createSnapshot', (_e, pageId: string, label?: string) =>
    createPageSnapshot(getEngine(), pageId, { kind: 'manual', label })
  )
  ipcMain.handle('page:restoreSnapshot', (_e, pageId: string, snapshotId: string) =>
    restorePageSnapshot(getEngine(), pageId, snapshotId)
  )
  ipcMain.handle('page:deleteSnapshot', (_e, pageId: string, snapshotId: string) =>
    deletePageSnapshot(getEngine(), pageId, snapshotId)
  )
  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    if (!targetPath || !existsSync(targetPath)) return false
    const errMsg = await shell.openPath(targetPath)
    return errMsg === ''
  })

  ipcMain.handle('font:list', () => core.listWorkspaceFonts())
  ipcMain.handle('font:import', (_e, filename: string, bytes: Uint8Array) => core.importWorkspaceFont(filename, bytes))
  ipcMain.handle('snippets:list', () => listCssSnippets(getEngine()))
  ipcMain.handle('snippets:setEnabled', (_e, filename: string, enabled: boolean) =>
    setCssSnippetEnabled(getEngine(), filename, enabled)
  )
  ipcMain.handle('snippets:createStarter', () => createStarterCssSnippet(getEngine()))
  ipcMain.handle('snippets:openFolder', async () => {
    const dir = getSnippetsDir(getEngine())
    mkdirSync(dir, { recursive: true })
    const err = await shell.openPath(dir)
    return err === ''
  })
  ipcMain.handle('plugins:list', () => listPlugins(getEngine()))
  ipcMain.handle('plugins:setSafeMode', (_e, safeMode: boolean) => setPluginsSafeMode(getEngine(), safeMode))
  ipcMain.handle('plugins:setEnabled', (_e, pluginId: string, enabled: boolean) =>
    setPluginEnabled(getEngine(), pluginId, enabled)
  )
  ipcMain.handle('plugins:createStarter', () => createStarterPlugin(getEngine()))
  ipcMain.handle('plugins:delete', (_e, pluginId: string) => deletePlugin(getEngine(), pluginId))
  ipcMain.handle('plugins:openFolder', async () => {
    const dir = getPluginsDir(getEngine())
    mkdirSync(dir, { recursive: true })
    const err = await shell.openPath(dir)
    return err === ''
  })
  ipcMain.handle('app:checkForUpdates', (_e, repoOverride?: string) =>
    checkForAppUpdates(app.getVersion(), repoOverride)
  )
  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) return false
    await shell.openExternal(url)
    return true
  })
  ipcMain.handle('ai:getConfig', () => readAiConfig(app.getPath('userData')))
  ipcMain.handle('ai:saveConfig', (_e, config: AiConfig) => saveAiConfig(app.getPath('userData'), config))
  ipcMain.handle('ai:fetchModels', (_e, config: AiConfig) => fetchAiModels(config))
  ipcMain.handle('ai:testConnection', (_e, config: AiConfig) => testAiConnection(config))
  ipcMain.handle('ai:stop', (event, id: string) => {
    aiRequests.get(`${event.sender.id}:${id}`)?.abort()
  })
  ipcMain.handle('ai:complete', async (event, request: AiCompletionRequest) => {
    const core = getEngine()
    if (request.workspacePath !== undefined && request.workspacePath !== core.workspaceDir) throw new Error('Workspace changed')
    const id = request.requestId
    const key = `${event.sender.id}:${id ?? crypto.randomUUID()}`
    if (aiRequests.has(key)) throw new Error('Duplicate AI request')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const sender = event.sender
    sender.once('destroyed', cancel)
    aiRequests.set(key, controller)
    try {
      return await runAiCompletion(app.getPath('userData'), core, request, controller.signal,
        id ? progress => { if (!sender.isDestroyed()) sender.send('ai:progress', id, progress) } : undefined)
    } finally {
      sender.removeListener('destroyed', cancel)
      aiRequests.delete(key)
    }
  })
  ipcMain.handle('ai:getMcpSetupInfo', () => {
    const candidates = [
      join(process.resourcesPath, 'mcp', 'dist', 'index.js'),
      join(app.getAppPath(), '..', 'mcp', 'dist', 'index.js'),
      join(process.cwd(), 'apps', 'mcp', 'dist', 'index.js')
    ]
    const found = candidates.find((p) => existsSync(p))
    return {
      workspaceDir: getEngine().workspaceDir,
      mcpEntryPath: found ?? candidates[1],
      mcpBuilt: Boolean(found),
      platform: process.platform
    }
  })
  ipcMain.handle('kv:get', (_e, key: string) => core.getKvState(key))
  ipcMain.handle('kv:set', (_e, key: string, value: unknown) => core.setKvState(key, value))

  ipcMain.handle('window:control', (event, action: WindowControlAction) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') win.close()
  })
  ipcMain.handle('window:isFullScreen', ({ sender }) =>
    BrowserWindow.fromWebContents(sender)?.isFullScreen() ?? false
  )

  attachEngineSubscriptions(getEngine())
}

function resolveAppIconPath(forMacDock = false): string | undefined {
  const filename = forMacDock ? 'icon-mac.png' : 'icon.png'
  const candidate = join(__dirname, '../../build', filename)
  return existsSync(candidate) ? candidate : undefined
}

function installTextContextMenu(win: BrowserWindow): void {
  const contents = win.webContents
  let sequence = 0
  let pending: TextMenuRequest | undefined
  contents.on('context-menu', (event, params) => {
    const { isEditable, selectionText, editFlags } = params
    const image = params.mediaType === 'image' && params.hasImageContents
    if (params.frame !== contents.mainFrame || (!isEditable && !selectionText && !image)) return
    event.preventDefault()
    // Electron reports window DIPs. Fixed-position elements use zoomed CSS pixels.
    const zoom = contents.getZoomFactor()
    pending = {
      id: ++sequence, x: params.x / zoom, y: params.y / zoom, editable: isEditable, image,
      canCut: isEditable && editFlags.canCut, canCopy: editFlags.canCopy,
      canPaste: isEditable && editFlags.canPaste,
      spellcheck: isEditable && params.formControlType !== 'input-password'
        ? contents.session.isSpellCheckerEnabled() : null
    }
    contents.send('text-menu:open', pending)
  })
  contents.ipc.on('text-menu:finish', (event, id: number, action?: TextMenuAction) => {
    if (event.senderFrame !== contents.mainFrame || !pending || pending.id !== id) return
    const menu = pending
    pending = undefined
    if (action === 'copyImage' && menu.image) {
      const zoom = contents.getZoomFactor()
      contents.copyImageAt(Math.round(menu.x * zoom), Math.round(menu.y * zoom))
    }
    if (action === 'cut' && menu.canCut) contents.cut()
    if (action === 'copy' && menu.canCopy) contents.copy()
    if (action === 'paste' && menu.canPaste) contents.paste()
    if (action === 'spellcheck' && menu.spellcheck !== null) contents.session.setSpellCheckerEnabled(!menu.spellcheck)
  })
  contents.on('did-navigate', () => { pending = undefined })
  win.on('blur', () => { pending = undefined })
}

function createMainWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'
  const iconPath = resolveAppIconPath()

  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 820,
    minHeight: 540,
    show: false,
    title: 'Topia',
    ...(iconPath ? { icon: iconPath } : {}),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 14, y: 12 } } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  installTextContextMenu(win)
  win.on('ready-to-show', () => {
    win.show()
  })
  win.on('enter-full-screen', () => win.webContents.send('window:fullscreenChanged', true))
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreenChanged', false))

  win.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalLink(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.setName('Topia')

app.whenReady().then(() => {
  const dockIconPath = resolveAppIconPath(true)
  if (process.platform === 'darwin' && dockIconPath) {
    app.dock?.setIcon(nativeImage.createFromPath(dockIconPath))
  }
  app.setAboutPanelOptions({
    applicationName: app.name,
    applicationVersion: app.getVersion(),
    iconPath: resolveAppIconPath()
  })

  const core = getEngine()
  registerAssetProtocol(activeEngineProxy)
  registerIpcHandlers(activeEngineProxy)
  startExternalSyncWatcher(core)
  setupApplicationMenu()

  mainWindow = createMainWindow()
  refreshSyncStatusForActiveEntry()
  databaseTemplateTimer = setInterval(runRepeatingTemplates, 30_000)
  cloudPollTimer = setInterval(() => {
    void checkAndPullFromCloud()
  }, 15_000)
  powerMonitor.on('resume', runRepeatingTemplates)
  runRepeatingTemplates()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  clearInterval(databaseTemplateTimer)
  clearInterval(cloudPollTimer)
  if (cloudPushTimer) {
    clearTimeout(cloudPushTimer)
    cloudPushTimer = undefined
  }
  if (dirtyForCloudSync) {
    void runCloudPush()
  }
  powerMonitor.removeListener('resume', runRepeatingTemplates)
  syncWatcher?.close()
  syncWatcher = null
  unsubscribeEngine?.()
  unsubscribeEngine = null
  cancelWorkspaceAi()
  engine?.close()
  engine = null
})
