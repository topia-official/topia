import type {
  AssetRecord,
  WorkspaceFont,
  BlockFormat,
  BlockDropPlacement,
  BlockProperties,
  BlockRecord,
  BlockSelectionCommand,
  BlockSubtree,
  BlockType,
  SlashBlockFormatInput,
  BreadcrumbItem,
  TabPageMetadata,
  PageBacklink,
  ResolvedWorkspaceLink,
  ClipboardParagraph,
  TextFormatRange,
  TextFormatMark,
  TextFormatMode,
  CollectionRecord,
  CollectionViewRecord,
  CommentRecord,
  CreateSimpleTableInput,
  SimpleTableEdit,
  CreateBlockInput,
  CreateDatabaseInput,
  LinkedDatabaseSource,
  DatabaseViewPastePlacement,
  InsertLinkedDatabaseInput,
  CreatePageInput,
  CreateReferencedSubpageInput,
  CreateReferencedPageInput,
  CreateReferencedSubpageResult,
  PageCreationLocation,
  DatabaseCellChange,
  DatabaseButtonConfig,
  DatabaseColorRule,
  DatabaseAttachmentInput,
  DatabaseFormSettings,
  DatabaseFormPropertyInput,
  DatabaseCellUpdateOptions,
  DatabaseBundle,
  DatabaseOptionEdit,
  DatabasePeekMode,
  DatabaseRowCreationOptions,
  DatabaseTemplateRepeat,
  DatabaseRowMovePreview,
  SubItemViewEdit,
  DependencyScheduling,
  RecordPropertyLayoutEdit,
  DatabasePropertyPlacement,
  FilterGroup,
  SortRule,
  TableGroupingPatch,
  BoardSettingsEdit,
  BoardSubgroupMove,
  GalleryContentPreview,
  GalleryLayoutEdit,
  CalendarLayoutEdit,
  TimelineLayoutEdit,
  ChartLayoutEdit,
  RollupConfiguration,
  ViewPropertyEdit,
  MoveBlockInput,
  WorkspaceImportReport,
  PageTreeNode,
  PropertyConversionResult,
  PropertySchema,
  PropertyType,
  RichText,
  SearchHit,
  SearchOptions,
  TrashedPage,
  TransactionRecord,
  ViewType,
  WorkspaceChangeEvent,
  WorkspaceSnapshot
} from '@topia/core'

export type TextMenuAction = 'cut' | 'copy' | 'paste' | 'spellcheck' | 'copyImage'
export interface TextMenuRequest {
  id: number
  x: number
  y: number
  editable: boolean
  image: boolean
  canCut: boolean
  canCopy: boolean
  canPaste: boolean
  spellcheck: boolean | null
}

export type WindowControlAction = 'minimize' | 'maximize' | 'close'
export type DesktopPlatform = 'darwin' | 'win32' | 'linux' | string

export interface UploadAssetPayload {
  filename: string
  mimeType: string
  bytes: Uint8Array | number[]
}

export type WorkspaceStorageType = 'local' | 'cloud' | 'server'

export interface RemoteServerConfig {
  url: string
  username?: string
  password?: string
}

export interface WorkspaceSyncStatus {
  enabled: boolean
  mode?: 'cloud' | 'server'
  state: 'idle' | 'syncing' | 'synced' | 'error'
  provider?: string
  syncDir?: string
  serverUrl?: string
  lastSyncedAt?: number
  revision?: number
  error?: string
}

export interface WorkspaceEntry {
  id: string
  name: string
  path: string
  icon?: string
  storage: WorkspaceStorageType
  syncDir?: string
  cloudProvider?: string
  remoteServer?: RemoteServerConfig
  lastSyncedAt?: number
  lastOpenedAt: number
}

export interface DetectedCloudFolder {
  provider: string
  path: string
  suggestedSyncDir: string
}

export interface WorkspaceListResult {
  activePath: string
  workspaces: WorkspaceEntry[]
  defaultRootDir: string
  detectedCloudFolders: DetectedCloudFolder[]
}

export type AiProviderPreset = 'deepseek' | 'openai' | 'siliconflow' | 'ollama' | 'custom'
export type AiReasoningEffort = 'off' | 'low' | 'medium' | 'high'

export interface AiProviderProfile {
  baseUrl: string
  apiKey: string
  model: string
  models: string[]
}

export interface AiConfig {
  enabled: boolean
  preset: AiProviderPreset
  baseUrl: string
  apiKey: string
  model: string
  models?: string[]
  providers?: Partial<Record<AiProviderPreset, AiProviderProfile>>
  reasoningEffort?: AiReasoningEffort
  contextWindow?: number
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type AiProgress =
  | { type: 'text'; text: string }
  | { type: 'thinking' }
  | { type: 'tool-start'; name: string }
  | { type: 'tool-end'; record: AiToolCallRecord }

export interface AiToolCallRecord {
  changedBlocks?: { id: string; pageId?: string; title: string }[]
  saved?: boolean
  name: string
  ok: boolean
  summary: string
}

export interface AiCompletionRequest {
  requestId?: string
  workspacePath?: string
  messages: AiChatMessage[]
  model?: string
  reasoningEffort?: AiReasoningEffort
  temperature?: number
  maxTokens?: number
  enableTools?: boolean
  allowEdit?: boolean
}

export interface AiCompletionResult {
  content: string
  reasoning?: string
  model: string
  toolCalls?: AiToolCallRecord[]
  usage?: {
    promptTokens?: number
    completionTokens?: number
    totalTokens?: number
  }
}

export interface McpSetupInfo {
  workspaceDir: string
  mcpEntryPath: string
  mcpBuilt: boolean
  platform: DesktopPlatform
}

export interface CssSnippetRecord {
  filename: string
  enabled: boolean
  css: string
  sizeBytes: number
}

export interface CssSnippetListResult {
  dir: string
  snippets: CssSnippetRecord[]
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  author?: string
  description?: string
  main?: string
}

export interface InstalledPluginRecord {
  id: string
  dirName: string
  manifest: PluginManifest
  enabled: boolean
  code: string
  css: string
  error?: string
}

export interface PluginListResult {
  dir: string
  safeMode: boolean
  plugins: InstalledPluginRecord[]
}

export interface AppUpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'unconfigured' | 'error'
  currentVersion: string
  latestVersion?: string
  releaseUrl?: string
  releaseNotes?: string
  publishedAt?: string
  repo?: string
  message?: string
}

export interface PageSnapshotSummary {
  id: string
  pageId: string
  title: string
  label?: string
  kind: 'auto' | 'manual' | 'before-restore'
  createdAt: number
  wordCount: number
  blockCount: number
  previewLines: string[]
}

export interface CreateWorkspacePayload {
  name: string
  directory?: string
  icon?: string
  storage?: WorkspaceStorageType
  syncDir?: string
  cloudProvider?: string
  remoteServer?: RemoteServerConfig
}

export interface ShareServiceStatus {
  origin: string
  configuredKey: boolean
}
export interface PageShareStatus extends ShareServiceStatus {
  expiresAt?: number
  omitAttachments?: boolean
  url?: string
}
export interface PublishedShare {
  pageId: string
  title: string
  url: string
  expiresAt?: number
}
export interface PublishSettings {
  omitAttachments?: boolean
  password: string
  keepPassword: boolean
  days: number
}
export interface TopiaDesktopApi {
  getShareService(): Promise<ShareServiceStatus>
  saveShareService(origin: string, token: string): Promise<ShareServiceStatus>
  testShareService(origin: string, token: string): Promise<void>
  listPublishedShares(): Promise<PublishedShare[]>
  onPageShareChanged(listener: (pageId: string) => void): () => void
  getPageShareStatus(pageId: string): Promise<PageShareStatus>
  publishPageShare(pageId: string, views: Record<string,string>, options: PublishSettings): Promise<PageShareStatus>
  revokePageShare(pageId: string): Promise<PageShareStatus>
  onTextMenu(listener: (request: TextMenuRequest) => void): () => void
  finishTextMenu(id: number, action?: TextMenuAction): void
  platform: DesktopPlatform
  getSnapshot: () => Promise<WorkspaceSnapshot>
  listWorkspaces: () => Promise<WorkspaceListResult>
  pickWorkspaceFolder: (defaultPath?: string) => Promise<string | null>
  createWorkspace: (input: CreateWorkspacePayload) => Promise<WorkspaceEntry>
  openWorkspaceFolder: (directory?: string) => Promise<WorkspaceEntry | null>
  switchWorkspace: (workspacePath: string) => Promise<WorkspaceEntry>
  removeWorkspaceFromList: (workspacePath: string) => Promise<void>
  syncWorkspaceNow: () => Promise<WorkspaceSyncStatus>
  enableWorkspaceCloudSync: (input: { syncDir: string; cloudProvider?: string; appendWorkspaceFolder?: boolean }) => Promise<WorkspaceSyncStatus>
  enableWorkspaceServerSync: (input: { remoteServer: RemoteServerConfig; provider?: string }) => Promise<WorkspaceSyncStatus>
  testRemoteServerConnection: (config: RemoteServerConfig) => Promise<{ ok: boolean; message: string }>
  disableWorkspaceCloudSync: () => Promise<WorkspaceSyncStatus>
  getWorkspaceSyncStatus: () => Promise<WorkspaceSyncStatus>
  onWorkspaceSyncStatusChanged: (listener: (status: WorkspaceSyncStatus) => void) => () => void
  renameSpace: (spaceId: string, name: string) => Promise<void>
  setSpaceIcon: (spaceId: string, icon: string) => Promise<void>
  getAppVersion: () => Promise<string>
  getPageTree: (spaceId?: string) => Promise<PageTreeNode[]>
  getTrashedPages: () => Promise<TrashedPage[]>
  emptyTrash: () => Promise<void>
  getBlock: (id: string) => Promise<BlockRecord | undefined>
  getBlockSubtree: (rootId: string, scope?: 'page') => Promise<BlockSubtree | undefined>
  getBreadcrumbs: (pageId: string) => Promise<BreadcrumbItem[]>
  getBacklinks: (pageId: string) => Promise<PageBacklink[]>
  resolveWorkspaceLink: (href: string) => Promise<ResolvedWorkspaceLink | undefined>
  getTabPageMetadata: (pageIds: string[]) => Promise<Record<string, TabPageMetadata>>
  createPage: (input: CreatePageInput) => Promise<BlockRecord>
  createReferencedSubpage: (input: CreateReferencedSubpageInput) => Promise<CreateReferencedSubpageResult>
  createReferencedPage: (input: CreateReferencedPageInput) => Promise<CreateReferencedSubpageResult>
  searchPageCreationLocations: (query: string) => Promise<PageCreationLocation[]>
  convertSimpleTableToDatabase: (tableId: string) => Promise<BlockRecord>
  createSimpleTable: (input: CreateSimpleTableInput) => Promise<BlockRecord>
  editSimpleTable: (tableId: string, edit: SimpleTableEdit) => Promise<BlockRecord>
  createBlock: (input: CreateBlockInput) => Promise<BlockRecord>
  updateBlockProperties: (blockId: string, patch: BlockProperties) => Promise<BlockRecord>
  updateBlockFormat: (blockId: string, patch: BlockFormat) => Promise<BlockRecord>
  applySlashBlockFormat: (input: SlashBlockFormatInput) => Promise<BlockRecord>
  insertTypedDivider: (blockId: string) => Promise<BlockRecord>
  turnBlocksInto: (blockIds: string[], type: BlockType) => Promise<void>
  convertLiteralToggle: (blockId: string) => Promise<BlockRecord>
  turnBlockInto: (blockId: string, newType: BlockType, title?: RichText, listFormat?: 'letters') => Promise<BlockRecord>
  ensureToggleChild: (blockId: string) => Promise<BlockRecord>
  splitBlock: (blockId: string, before: RichText, after: RichText, toggleExpanded?: boolean) => Promise<BlockRecord>
  formatTextRanges: (ranges: TextFormatRange[], mark: TextFormatMark, mode: TextFormatMode) => Promise<void>
  replaceTextRange: (blockIds: string[], startOffset: number, endOffset: number, inserted: string | ClipboardParagraph[]) => Promise<BlockRecord>
  mergeBlocks: (sourceId: string, targetId: string, merged: RichText) => Promise<BlockRecord>
  editSelectedBlocks: (pageId: string, ids: string[], command: BlockSelectionCommand, revealedToggleIds?: string[]) => Promise<string[]>
  duplicateBlockAt: (id: string, targetId: string, zone: BlockDropPlacement) => Promise<BlockRecord>
  duplicateBlock: (blockId: string) => Promise<BlockRecord>
  indentBlock: (blockId: string) => Promise<BlockRecord | undefined>
  outdentBlock: (blockId: string) => Promise<BlockRecord | undefined>
  wrapBlocksInColumns: (
    targetBlockId: string,
    draggedBlockId: string,
    side: 'left' | 'right'
  ) => Promise<void>
  copySyncedLink: (id: string) => Promise<void>
  pasteSyncedLink: (link: string, pageId: string, afterId?: string) => Promise<BlockRecord>
  createSyncedReference: (
    sourceSyncedBlockId: string,
    parentId: string,
    afterId?: string
  ) => Promise<BlockRecord>
  listComments: (blockId: string) => Promise<CommentRecord[]>
  addComment: (blockId: string, text: string) => Promise<CommentRecord>
  resolveComment: (commentId: string, resolved: boolean) => Promise<CommentRecord>
  createDatabase: (input: CreateDatabaseInput) => Promise<{
    block: BlockRecord
    collection: CollectionRecord
    view: CollectionViewRecord
  }>
  listLinkedDatabaseSources: () => Promise<LinkedDatabaseSource[]>
  previewDatabaseRowMove: (sourceId: string, rowIds: string[], destinationId: string) => Promise<DatabaseRowMovePreview>
  moveDatabaseRows: (sourceId: string, rowIds: string[], destinationId: string, token: string) => Promise<void>
  copyDatabaseViewLink: (viewBlockId: string, viewId: string) => Promise<void>
  setDatabaseViewSidebarPin: (blockId: string, viewId: string, pinned: boolean) => Promise<void>
  pasteDatabaseViewLink: (link: string, pageId: string, placement?: DatabaseViewPastePlacement) => Promise<BlockRecord>
  insertLinkedDatabaseView: (input: InsertLinkedDatabaseInput) => Promise<{ block: BlockRecord; view: CollectionViewRecord }>
  createLinkedDatabaseView: (
    collectionId: string,
    parentId: string,
    afterId?: string
  ) => Promise<{ block: BlockRecord; view: CollectionViewRecord }>
  listCollections: () => Promise<CollectionRecord[]>
  getDatabaseBundle: (collectionId: string, viewIds?: string[], viewBlockId?: string) => Promise<DatabaseBundle | undefined>
  updateCollection: (
    collectionId: string,
    patch: Partial<Pick<CollectionRecord, 'name' | 'description' | 'icon' | 'schema'>>
  ) => Promise<CollectionRecord>
  createDatabaseTemplate: (collectionId: string) => Promise<BlockRecord>
  duplicateDatabaseTemplate: (collectionId: string, templateId: string) => Promise<BlockRecord>
  trashDatabaseTemplate: (collectionId: string, templateId: string) => Promise<void>
  setDatabaseTemplateRepeat: (collectionId: string, templateId: string, repeat: DatabaseTemplateRepeat | null) => Promise<void>
  setDatabaseDefaultTemplate: (collectionId: string, viewId: string | null, templateId?: string | null) => Promise<void>
  setDatabaseSubItems: (collectionId: string, enabled: boolean) => Promise<void>
  setDatabaseDependencies: (collectionId: string, enabled: boolean) => Promise<void>
  updateDatabaseDependencyScheduling: (collectionId: string, settings: DependencyScheduling) => Promise<void>
  updateDatabaseSubItemView: (viewId: string, edit: SubItemViewEdit) => Promise<CollectionViewRecord>
  createDatabaseRowForView: (viewId: string, options?: DatabaseRowCreationOptions) => Promise<BlockRecord>
  applyDatabaseTemplateToRow: (rowId: string, templateId: string) => Promise<BlockRecord>
  createDatabaseRowFromTemplate: (collectionId: string, templateId: string) => Promise<BlockRecord>
  createDatabaseRow: (
    collectionId: string,
    initialProps?: BlockProperties,
    title?: string
  ) => Promise<BlockRecord>
  duplicateDatabaseRows: (collectionId: string, rowIds: string[], viewId?: string) => Promise<BlockRecord[]>
  moveTableRow: (viewId: string, rowId: string, targetId: string, side: 'before' | 'after') => Promise<void>
  moveGalleryCard: (viewId: string, rowId: string, targetId: string, side: 'before' | 'after') => Promise<void>
  getGalleryContentPreviews: (viewId: string, rowIds: string[]) => Promise<Record<string, GalleryContentPreview>>
  updateGalleryLayout: (viewId: string, edit: GalleryLayoutEdit) => Promise<void>
  updateCalendarLayout: (viewId: string, edit: CalendarLayoutEdit) => Promise<void>
  updateTimelineLayout: (viewId: string, edit: TimelineLayoutEdit) => Promise<void>
  updateChartLayout: (viewId: string, edit: ChartLayoutEdit) => Promise<void>
  moveBoardRow: (viewId: string, rowId: string, group: string | null, beforeId: string | null, expectedPropertyId?: string | null, sourceGroup?: string | null, subgroup?: BoardSubgroupMove) => Promise<void>
  deleteDatabaseRows: (collectionId: string, rowIds: string[]) => Promise<void>
  updateDatabaseRowProperties: (collectionId: string, changes: DatabaseCellChange[], createRowIds?: string[], options?: DatabaseCellUpdateOptions) => Promise<void>
  updateDatabaseRowProperty: (
    rowBlockId: string,
    propertyId: string,
    value: unknown
  ) => Promise<BlockRecord>
  createAndSelectDatabaseOption: (collectionId: string, propertyId: string, rowId: string, name: string) => Promise<void>
  createDatabaseOption: (collectionId: string, propertyId: string, name: string) => Promise<void>
  setDatabaseRelationLink: (rowId: string, propId: string, targetId: string, linked: boolean) => Promise<BlockRecord>
  renameDatabaseProperty: (collectionId: string, propertyId: string, name: string, expectedName: string) => Promise<void>
  updateDatabaseFormula: (collectionId: string, propertyId: string, expression: string, expected: string) => Promise<void>
  setDatabaseButton: (collectionId: string, propertyId: string, config: DatabaseButtonConfig, expected?: DatabaseButtonConfig) => Promise<void>
  runDatabaseButton: (collectionId: string, rowId: string, propertyId: string, expected: DatabaseButtonConfig, confirmed?: boolean) => Promise<string | undefined>
  updateDatabaseRollup: (collectionId: string, propId: string, configuration: RollupConfiguration, expected?: RollupConfiguration) => Promise<void>
  updateDatabaseOption: (collectionId: string, propertyId: string, optionId: string, edit: DatabaseOptionEdit) => Promise<void>
  addDatabaseProperty: (collectionId: string, prop: PropertySchema, placement?: DatabasePropertyPlacement) => Promise<CollectionRecord>
  createRelationProperty: (
    sourceCollectionId: string,
    targetCollectionId: string,
    name: string,
    dualProperty?: boolean,
    placement?: DatabasePropertyPlacement
  ) => Promise<CollectionRecord>
  previewDatabasePropertyConversion: (
    collectionId: string, propertyId: string, targetType: PropertyType
  ) => Promise<PropertyConversionResult>
  convertDatabaseProperty: (
    collectionId: string, propertyId: string, targetType: PropertyType, allowLoss?: boolean, expectedLossToken?: string
  ) => Promise<void>
  duplicateDatabaseProperty: (collectionId: string, propertyId: string, viewId?: string) => Promise<PropertySchema>
  updateRecordPropertyLayout: (collectionId: string, edit: RecordPropertyLayoutEdit) => Promise<CollectionRecord>
  deleteDatabaseProperty: (collectionId: string, propertyId: string) => Promise<CollectionRecord>
  setDatabaseViewPeekMode: (viewId: string, mode: DatabasePeekMode) => Promise<void>
  setTableFrozenColumn: (viewId: string, propertyId: string | null) => Promise<void>
  updateTableGrouping: (viewId: string, patch: TableGroupingPatch) => Promise<CollectionViewRecord>
  updateBoardSettings: (viewId: string, edit: BoardSettingsEdit) => Promise<CollectionViewRecord>
  updateDatabaseViewPropertyLayout: (viewId: string, edit: ViewPropertyEdit) => Promise<void>
  updateDatabaseViewAggregation: (viewId: string, propertyId: string, aggregation: string, expected: string) => Promise<void>
  updateDatabaseViewSorts: (viewId: string, sorts: SortRule[], expected: SortRule[]) => Promise<void>
  updateDatabaseViewFilter: (viewId: string, filter: FilterGroup | null, expected: FilterGroup | null) => Promise<void>
  updateDatabaseViewColors: (viewId: string, rules: DatabaseColorRule[], expected: DatabaseColorRule[]) => Promise<void>
  updateDatabaseForm: (viewId: string, settings: DatabaseFormSettings, expected: DatabaseFormSettings, additions?: DatabaseFormPropertyInput[]) => Promise<void>
  submitDatabaseForm: (viewId: string, answers: Record<string, unknown>, expected: DatabaseFormSettings,
    attachments?: Record<string, DatabaseAttachmentInput[]>) => Promise<BlockRecord>
  setDatabaseAttachments: (rowId: string, propertyId: string, expected: string[], files: DatabaseAttachmentInput[]) => Promise<string[]>
  ensureDatabaseViewDateProperty: (viewId: string, chosenPropertyId?: string) => Promise<CollectionViewRecord>
  createDatabaseView: (
    collectionId: string,
    viewBlockId: string,
    name: string,
    type: ViewType
  ) => Promise<CollectionViewRecord>
  updateDatabaseView: (
    viewId: string,
    patch: Partial<Pick<CollectionViewRecord, 'name' | 'type' | 'query' | 'format'>>
  ) => Promise<CollectionViewRecord>
  moveDatabaseView: (viewBlockId: string, viewId: string, targetId: string, side: 'before' | 'after') => Promise<void>
  duplicateDatabaseView: (viewBlockId: string, viewId: string) => Promise<CollectionViewRecord>
  deleteDatabaseView: (viewBlockId: string, viewId: string) => Promise<void>
  moveBlock: (input: MoveBlockInput) => Promise<BlockRecord>
  trashBlock: (blockId: string) => Promise<void>
  trashCopiedBlocks: (rootIds: string[], snapshot: BlockRecord[]) => Promise<void>
  batchTrashBlocks: (blockIds: string[]) => Promise<void>
  restoreBlock: (blockId: string) => Promise<BlockRecord>
  permanentlyDeleteBlock: (blockId: string) => Promise<void>
  toggleFavorite: (pageId: string) => Promise<BlockRecord>
  recordPageVisit: (pageId: string) => Promise<void>
  search: (query: string, limit?: number, options?: SearchOptions) => Promise<SearchHit[]>
  undo: () => Promise<TransactionRecord | undefined>
  redo: () => Promise<TransactionRecord | undefined>
  getRecentTransactions: (limit?: number) => Promise<TransactionRecord[]>
  uploadAsset: (payload: UploadAssetPayload) => Promise<AssetRecord>
  replaceBlockAttachment: (blockId: string, expectedSource: string, payload: UploadAssetPayload) => Promise<BlockRecord>
  openExternalLink: (href: string) => Promise<boolean>
  openAsset: (sourceUrl: string) => Promise<boolean>
  downloadAsset: (sourceUrl: string) => Promise<boolean>
  copyImageAt: (x: number, y: number) => Promise<void>
  copyImage: (png: Uint8Array) => Promise<void>
  importWorkspaceFolder: () => Promise<{ canceled: boolean; report?: WorkspaceImportReport }>
  exportWorkspaceMarkdown: () => Promise<{
    canceled: boolean
    result?: { pagesExported: number; assetsExported: number; outputDir: string }
  }>
  exportPageMarkdown: (pageId: string, defaultFilename?: string) => Promise<{
    canceled: boolean
    filePath?: string
  }>
  createBackup: () => Promise<{ backupDir: string; timestamp: number }>
  getPageHistory: (pageId: string, limit?: number) => Promise<TransactionRecord[]>
  listPageSnapshots: (pageId: string) => Promise<PageSnapshotSummary[]>
  createPageSnapshot: (pageId: string, label?: string) => Promise<PageSnapshotSummary>
  restorePageSnapshot: (pageId: string, snapshotId: string) => Promise<PageSnapshotSummary>
  deletePageSnapshot: (pageId: string, snapshotId: string) => Promise<void>
  openLocalPath: (targetPath: string) => Promise<boolean>
  listWorkspaceFonts: () => Promise<WorkspaceFont[]>
  importWorkspaceFont: (filename: string, bytes: Uint8Array) => Promise<WorkspaceFont>
  listCssSnippets: () => Promise<CssSnippetListResult>
  setCssSnippetEnabled: (filename: string, enabled: boolean) => Promise<CssSnippetListResult>
  createStarterCssSnippet: () => Promise<CssSnippetListResult>
  openCssSnippetsFolder: () => Promise<boolean>
  listPlugins: () => Promise<PluginListResult>
  setPluginsSafeMode: (safeMode: boolean) => Promise<PluginListResult>
  setPluginEnabled: (pluginId: string, enabled: boolean) => Promise<PluginListResult>
  createStarterPlugin: () => Promise<PluginListResult>
  deletePlugin: (pluginId: string) => Promise<PluginListResult>
  openPluginsFolder: () => Promise<boolean>
  checkForUpdates: (repoOverride?: string) => Promise<AppUpdateCheckResult>
  openExternalUrl: (url: string) => Promise<boolean>
  getAiConfig: () => Promise<AiConfig>
  saveAiConfig: (config: AiConfig) => Promise<AiConfig>
  fetchAiModels: (config: AiConfig) => Promise<string[]>
  testAiConnection: (config: AiConfig) => Promise<{ ok: boolean; message: string; latencyMs?: number }>
  stopAi: (requestId: string) => Promise<void>
  onAiProgress: (listener: (requestId: string, progress: AiProgress) => void) => () => void
  aiComplete: (request: AiCompletionRequest) => Promise<AiCompletionResult>
  getMcpSetupInfo: () => Promise<McpSetupInfo>
  getKvState: <T>(key: string) => Promise<T | undefined>
  setKvState: <T>(key: string, value: T) => Promise<void>
  windowControl: (action: WindowControlAction) => Promise<void>
  isWindowFullScreen: () => Promise<boolean>
  onWindowFullScreenChanged: (listener: (fullScreen: boolean) => void) => () => void
  onWorkspaceChanged: (listener: (event: WorkspaceChangeEvent) => void) => () => void
  onShortcutCommand: (listener: (command: string) => void) => () => void
}
