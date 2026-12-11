import { contextBridge, ipcRenderer } from 'electron'
import type { WorkspaceChangeEvent } from '@topia/core'
import type { AiProgress, TextMenuRequest, TopiaDesktopApi, UploadAssetPayload, WindowControlAction, WorkspaceSyncStatus } from '../shared/ipc'

const api: TopiaDesktopApi = {
  platform: process.platform,
  getShareService: () => ipcRenderer.invoke('share:service'),
  saveShareService: (origin,token) => ipcRenderer.invoke('share:save-service',origin,token),
  testShareService: (origin,token) => ipcRenderer.invoke('share:test-service',origin,token),
  listPublishedShares: () => ipcRenderer.invoke('share:list'),
  getPageShareStatus: id => ipcRenderer.invoke('share:status',id),
  onPageShareChanged: listener => {
    const handler = (_event: Electron.IpcRendererEvent, pageId: string) => listener(pageId)
    ipcRenderer.on('share:changed', handler)
    return () => ipcRenderer.removeListener('share:changed', handler)
  },
  publishPageShare: (id,views,options) => ipcRenderer.invoke('share:publish',id,views,options),
  revokePageShare: id => ipcRenderer.invoke('share:revoke',id),
  onTextMenu: listener => {
    const handler = (_event: Electron.IpcRendererEvent, request: TextMenuRequest) => listener(request)
    ipcRenderer.on('text-menu:open', handler)
    return () => ipcRenderer.removeListener('text-menu:open', handler)
  },
  finishTextMenu: (id, action) => ipcRenderer.send('text-menu:finish', id, action),
  getSnapshot: () => ipcRenderer.invoke('workspace:snapshot'),
  listWorkspaces: () => ipcRenderer.invoke('workspaces:list'),
  pickWorkspaceFolder: (defaultPath) => ipcRenderer.invoke('workspaces:pickFolder', defaultPath),
  createWorkspace: (input) => ipcRenderer.invoke('workspaces:create', input),
  openWorkspaceFolder: (directory) => ipcRenderer.invoke('workspaces:openFolder', directory),
  switchWorkspace: (workspacePath) => ipcRenderer.invoke('workspaces:switch', workspacePath),
  removeWorkspaceFromList: (workspacePath) => ipcRenderer.invoke('workspaces:remove', workspacePath),
  syncWorkspaceNow: () => ipcRenderer.invoke('workspaces:syncNow'),
  enableWorkspaceCloudSync: (input) => ipcRenderer.invoke('workspaces:enableCloudSync', input),
  enableWorkspaceServerSync: (input) => ipcRenderer.invoke('workspaces:enableServerSync', input),
  testRemoteServerConnection: (config) => ipcRenderer.invoke('workspaces:testServer', config),
  disableWorkspaceCloudSync: () => ipcRenderer.invoke('workspaces:disableCloudSync'),
  getWorkspaceSyncStatus: () => ipcRenderer.invoke('workspaces:syncStatus'),
  onWorkspaceSyncStatusChanged: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, status: WorkspaceSyncStatus) => {
      listener(status)
    }
    ipcRenderer.on('workspaces:syncStatusChanged', handler)
    return () => {
      ipcRenderer.removeListener('workspaces:syncStatusChanged', handler)
    }
  },
  renameSpace: (spaceId, name) => ipcRenderer.invoke('workspace:rename', spaceId, name),
  setSpaceIcon: (spaceId, icon) => ipcRenderer.invoke('workspace:setIcon', spaceId, icon),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  getPageTree: (spaceId) => ipcRenderer.invoke('workspace:pageTree', spaceId),
  getBlock: id => ipcRenderer.invoke('block:get', id),
  getTrashedPages: () => ipcRenderer.invoke('workspace:trash'),
  emptyTrash: () => ipcRenderer.invoke('workspace:emptyTrash'),
  getBlockSubtree: (rootId, scope) => ipcRenderer.invoke('block:subtree', rootId, scope),
  getBreadcrumbs: (pageId) => ipcRenderer.invoke('block:breadcrumbs', pageId),
  getBacklinks: (pageId) => ipcRenderer.invoke('block:backlinks', pageId),
  resolveWorkspaceLink: href => ipcRenderer.invoke('block:resolveWorkspaceLink', href),
  getTabPageMetadata: pageIds => ipcRenderer.invoke('page:tabMetadata', pageIds),
  createPage: (input) => ipcRenderer.invoke('page:create', input),
  createReferencedSubpage: (input) => ipcRenderer.invoke('page:createReferencedSubpage', input),
  createReferencedPage: (input) => ipcRenderer.invoke('page:createReferencedPage', input),
  searchPageCreationLocations: (query) => ipcRenderer.invoke('page:searchCreationLocations', query),
  convertSimpleTableToDatabase: (tableId) => ipcRenderer.invoke('block:convertSimpleTableToDatabase', tableId),
  createSimpleTable: (input) => ipcRenderer.invoke('block:createSimpleTable', input),
  editSimpleTable: (tableId, edit) => ipcRenderer.invoke('block:editSimpleTable', tableId, edit),
  createBlock: (input) => ipcRenderer.invoke('block:create', input),
  updateBlockProperties: (blockId, patch) =>
    ipcRenderer.invoke('block:updateProps', blockId, patch),
  updateBlockFormat: (blockId, patch) => ipcRenderer.invoke('block:updateFormat', blockId, patch),
  applySlashBlockFormat: input => ipcRenderer.invoke('block:applySlashFormat', input),
  insertTypedDivider: id => ipcRenderer.invoke('block:insertTypedDivider', id),
  turnBlocksInto: (ids, type) => ipcRenderer.invoke('block:turnManyInto', ids, type),
  convertLiteralToggle: blockId => ipcRenderer.invoke('block:convertLiteralToggle', blockId),
  turnBlockInto: (blockId, newType, title, listFormat) => ipcRenderer.invoke('block:turnInto', blockId, newType, title, listFormat),
  ensureToggleChild: id => ipcRenderer.invoke('block:ensureToggleChild', id),
  splitBlock: (id, before, after, toggleExpanded) => ipcRenderer.invoke('block:split', id, before, after, toggleExpanded),
  formatTextRanges: (ranges, mark, mode) => ipcRenderer.invoke('block:formatTextRanges', ranges, mark, mode),
  replaceTextRange: (ids, start, end, inserted) => ipcRenderer.invoke('block:replaceRange', ids, start, end, inserted),
  mergeBlocks: (sourceId, targetId, merged) =>
    ipcRenderer.invoke('block:merge', sourceId, targetId, merged),
  editSelectedBlocks: (pageId, ids, command, revealed) => ipcRenderer.invoke('block:editSelection', pageId, ids, command, revealed),
  duplicateBlockAt: (id, targetId, zone) => ipcRenderer.invoke('block:duplicateAt', id, targetId, zone),
  duplicateBlock: (blockId) => ipcRenderer.invoke('block:duplicate', blockId),
  indentBlock: (blockId) => ipcRenderer.invoke('block:indent', blockId),
  outdentBlock: (blockId) => ipcRenderer.invoke('block:outdent', blockId),
  wrapBlocksInColumns: (targetBlockId, draggedBlockId, side) =>
    ipcRenderer.invoke('block:wrapColumns', targetBlockId, draggedBlockId, side),
  copySyncedLink: id => ipcRenderer.invoke('block:copySyncedLink', id),
  pasteSyncedLink: (link, pageId, afterId) => ipcRenderer.invoke('block:pasteSyncedLink', link, pageId, afterId),
  createSyncedReference: (sourceSyncedBlockId, parentId, afterId) =>
    ipcRenderer.invoke('block:createSyncedRef', sourceSyncedBlockId, parentId, afterId),
  listComments: (blockId) => ipcRenderer.invoke('comments:list', blockId),
  addComment: (blockId, text) => ipcRenderer.invoke('comments:add', blockId, text),
  resolveComment: (commentId, resolved) =>
    ipcRenderer.invoke('comments:resolve', commentId, resolved),
  createDatabase: (input) => ipcRenderer.invoke('db:create', input),
  listLinkedDatabaseSources: () => ipcRenderer.invoke('db:listLinkedSources'),
  previewDatabaseRowMove: (sourceId, rowIds, destinationId) => ipcRenderer.invoke('db:previewRowMove', sourceId, rowIds, destinationId),
  moveDatabaseRows: (sourceId, rowIds, destinationId, token) => ipcRenderer.invoke('db:moveRows', sourceId, rowIds, destinationId, token),
  copyDatabaseViewLink: (viewBlockId, viewId) => ipcRenderer.invoke('db:copyViewLink', viewBlockId, viewId),
  setDatabaseViewSidebarPin: (blockId, viewId, pinned) => ipcRenderer.invoke('db:setViewSidebarPin', blockId, viewId, pinned),
  pasteDatabaseViewLink: (link, pageId, placement) => ipcRenderer.invoke('db:pasteViewLink', link, pageId, placement),
  insertLinkedDatabaseView: (input) => ipcRenderer.invoke('db:insertLinked', input),
  createLinkedDatabaseView: (collectionId, parentId, afterId) =>
    ipcRenderer.invoke('db:createLinked', collectionId, parentId, afterId),
  listCollections: () => ipcRenderer.invoke('db:list'),
  getDatabaseBundle: (collectionId, viewIds, viewBlockId) =>
    ipcRenderer.invoke('db:bundle', collectionId, viewIds, viewBlockId),
  updateCollection: (collectionId, patch) =>
    ipcRenderer.invoke('db:updateCollection', collectionId, patch),
  setDatabaseDefaultTemplate: (collectionId, viewId, templateId) =>
    ipcRenderer.invoke('db:setDefaultTemplate', collectionId, viewId, templateId),
  setDatabaseSubItems: (collectionId, enabled) => ipcRenderer.invoke('db:setSubItems', collectionId, enabled),
  setDatabaseDependencies: (collectionId, enabled) => ipcRenderer.invoke('db:setDependencies', collectionId, enabled),
  updateDatabaseDependencyScheduling: (collectionId, settings) => ipcRenderer.invoke('db:scheduleDependencies', collectionId, settings),
  updateDatabaseSubItemView: (viewId, edit) => ipcRenderer.invoke('db:updateSubItemView', viewId, edit),
  createDatabaseRowForView: (viewId, options) => ipcRenderer.invoke('db:createRowForView', viewId, options),
  createDatabaseTemplate: collectionId => ipcRenderer.invoke('db:createTemplate', collectionId),
  duplicateDatabaseTemplate: (collectionId, templateId) => ipcRenderer.invoke('db:duplicateTemplate', collectionId, templateId),
  trashDatabaseTemplate: (collectionId, templateId) => ipcRenderer.invoke('db:trashTemplate', collectionId, templateId),
  setDatabaseTemplateRepeat: (collectionId, templateId, repeat) => ipcRenderer.invoke('db:setTemplateRepeat', collectionId, templateId, repeat),
  applyDatabaseTemplateToRow: (rowId, templateId) => ipcRenderer.invoke('db:applyTemplateToRow', rowId, templateId),
  createDatabaseRowFromTemplate: (collectionId, templateId) => ipcRenderer.invoke('db:createRowFromTemplate', collectionId, templateId),
  createDatabaseRow: (collectionId, initialProps, title) =>
    ipcRenderer.invoke('db:createRow', collectionId, initialProps, title),
  duplicateDatabaseRows: (collectionId, rowIds, viewId) => ipcRenderer.invoke('db:duplicateRows', collectionId, rowIds, viewId),
  moveTableRow: (viewId, rowId, targetId, side) => ipcRenderer.invoke('db:moveTableRow', viewId, rowId, targetId, side),
  moveGalleryCard: (viewId, rowId, targetId, side) => ipcRenderer.invoke('db:moveGalleryCard', viewId, rowId, targetId, side),
  getGalleryContentPreviews: (viewId, ids) => ipcRenderer.invoke('db:getGalleryContentPreviews', viewId, ids),
  updateGalleryLayout: (viewId, edit) => ipcRenderer.invoke('db:updateGalleryLayout', viewId, edit),
  updateCalendarLayout: (viewId, edit) => ipcRenderer.invoke('db:updateCalendarLayout', viewId, edit),
  updateTimelineLayout: (viewId, edit) => ipcRenderer.invoke('db:updateTimelineLayout', viewId, edit),
  updateChartLayout: (viewId, edit) => ipcRenderer.invoke('db:updateChartLayout', viewId, edit),
  moveBoardRow: (viewId, rowId, group, beforeId, expectedPropertyId, sourceGroup, subgroup) =>
    ipcRenderer.invoke('db:moveBoardRow', viewId, rowId, group, beforeId, expectedPropertyId, sourceGroup, subgroup),
  deleteDatabaseRows: (collectionId, rowIds) => ipcRenderer.invoke('db:deleteRows', collectionId, rowIds),
  updateDatabaseRowProperties: (collectionId, changes, createRowIds, options) =>
    ipcRenderer.invoke('db:updateRowProperties', collectionId, changes, createRowIds, options),
  updateDatabaseRowProperty: (rowBlockId, propertyId, value) =>
    ipcRenderer.invoke('db:updateRowProp', rowBlockId, propertyId, value),
  setDatabaseRelationLink: (rowId, propId, targetId, linked) => ipcRenderer.invoke('db:setRelationLink', rowId, propId, targetId, linked),
  renameDatabaseProperty: (collectionId, propertyId, name, expectedName) =>
    ipcRenderer.invoke('db:renameProperty', collectionId, propertyId, name, expectedName),
  updateDatabaseFormula: (collectionId, propertyId, expression, expected) => ipcRenderer.invoke('db:updateFormula', collectionId, propertyId, expression, expected),
  setDatabaseButton: (collectionId, propertyId, config, expected) => ipcRenderer.invoke('db:setButton', collectionId, propertyId, config, expected),
  runDatabaseButton: (collectionId, rowId, propertyId, expected, confirmed) => ipcRenderer.invoke('db:runButton', collectionId, rowId, propertyId, expected, confirmed),
  updateDatabaseRollup: (collectionId, propId, configuration, expected) => ipcRenderer.invoke('db:updateRollup', collectionId, propId, configuration, expected),
  createAndSelectDatabaseOption: (collectionId, propertyId, rowId, name) =>
    ipcRenderer.invoke('db:createAndSelectOption', collectionId, propertyId, rowId, name),
  createDatabaseOption: (collectionId, propertyId, name) =>
    ipcRenderer.invoke('db:createOption', collectionId, propertyId, name),
  updateDatabaseOption: (collectionId, propertyId, optionId, edit) =>
    ipcRenderer.invoke('db:updateOption', collectionId, propertyId, optionId, edit),
  addDatabaseProperty: (collectionId, prop, placement) =>
    ipcRenderer.invoke('db:addProp', collectionId, prop, placement),
  createRelationProperty: (sourceCollectionId, targetCollectionId, name, dualProperty, placement) =>
    ipcRenderer.invoke(
      'db:createRelationProp',
      sourceCollectionId,
      targetCollectionId,
      name,
      dualProperty,
      placement
    ),
  previewDatabasePropertyConversion: (collectionId, propertyId, targetType) =>
    ipcRenderer.invoke('db:previewPropertyConversion', collectionId, propertyId, targetType),
  convertDatabaseProperty: (collectionId, propertyId, targetType, allowLoss = false, expectedLossToken) =>
    ipcRenderer.invoke('db:convertProperty', collectionId, propertyId, targetType, allowLoss, expectedLossToken),
  duplicateDatabaseProperty: (collectionId, propertyId, viewId) =>
    ipcRenderer.invoke('db:duplicateProp', collectionId, propertyId, viewId),
  updateRecordPropertyLayout: (collectionId, edit) =>
    ipcRenderer.invoke('db:updateRecordPropertyLayout', collectionId, edit),
  deleteDatabaseProperty: (collectionId, propertyId) =>
    ipcRenderer.invoke('db:deleteProp', collectionId, propertyId),
  setDatabaseViewPeekMode: (viewId, mode) => ipcRenderer.invoke('db:setDatabaseViewPeekMode', viewId, mode),
  setTableFrozenColumn: (viewId, propertyId) => ipcRenderer.invoke('db:setTableFrozenColumn', viewId, propertyId),
  updateTableGrouping: (viewId, patch) => ipcRenderer.invoke('db:updateTableGrouping', viewId, patch),
  updateBoardSettings: (viewId, edit) => ipcRenderer.invoke('db:updateBoardSettings', viewId, edit),
  updateDatabaseViewPropertyLayout: (viewId, edit) => ipcRenderer.invoke('db:updateDatabaseViewPropertyLayout', viewId, edit),
  updateDatabaseViewAggregation: (viewId, propertyId, aggregation, expected) => ipcRenderer.invoke('db:updateViewAggregation', viewId, propertyId, aggregation, expected),
  updateDatabaseViewSorts: (viewId, sorts, expected) => ipcRenderer.invoke('db:updateViewSorts', viewId, sorts, expected),
  updateDatabaseViewFilter: (viewId, filter, expected) => ipcRenderer.invoke('db:updateViewFilter', viewId, filter, expected),
  updateDatabaseViewColors: (viewId, rules, expected) => ipcRenderer.invoke('db:updateViewColors', viewId, rules, expected),
  updateDatabaseForm: (viewId, settings, expected, additions) => ipcRenderer.invoke('db:updateForm', viewId, settings, expected, additions),
  submitDatabaseForm: (viewId, answers, expected, attachments) => ipcRenderer.invoke('db:submitForm', viewId, answers, expected, attachments),
  setDatabaseAttachments: (rowId, propertyId, expected, files) => ipcRenderer.invoke('db:setAttachments', rowId, propertyId, expected, files),
  ensureDatabaseViewDateProperty: (viewId, chosenPropertyId) =>
    ipcRenderer.invoke('db:ensureViewDateProperty', viewId, chosenPropertyId),
  createDatabaseView: (collectionId, viewBlockId, name, type) =>
    ipcRenderer.invoke('db:createView', collectionId, viewBlockId, name, type),
  updateDatabaseView: (viewId, patch) => ipcRenderer.invoke('db:updateView', viewId, patch),
  moveDatabaseView: (viewBlockId, viewId, targetId, side) =>
    ipcRenderer.invoke('db:moveView', viewBlockId, viewId, targetId, side),
  duplicateDatabaseView: (viewBlockId, viewId) =>
    ipcRenderer.invoke('db:duplicateView', viewBlockId, viewId),
  deleteDatabaseView: (viewBlockId, viewId) =>
    ipcRenderer.invoke('db:deleteView', viewBlockId, viewId),
  moveBlock: (input) => ipcRenderer.invoke('block:move', input),
  trashBlock: (blockId) => ipcRenderer.invoke('block:trash', blockId),
  trashCopiedBlocks: (ids, snapshot) => ipcRenderer.invoke('block:trashCopied', ids, snapshot),
  batchTrashBlocks: (blockIds) => ipcRenderer.invoke('block:batchTrash', blockIds),
  restoreBlock: (blockId) => ipcRenderer.invoke('block:restore', blockId),
  permanentlyDeleteBlock: (blockId) => ipcRenderer.invoke('block:deletePermanent', blockId),
  toggleFavorite: (pageId) => ipcRenderer.invoke('page:toggleFavorite', pageId),
  recordPageVisit: (pageId) => ipcRenderer.invoke('search:visit', pageId),
  search: (query, limit, options) => ipcRenderer.invoke('search:query', query, limit, options),
  undo: () => ipcRenderer.invoke('tx:undo'),
  redo: () => ipcRenderer.invoke('tx:redo'),
  getRecentTransactions: (limit) => ipcRenderer.invoke('tx:recent', limit),
  uploadAsset: (payload: UploadAssetPayload) => ipcRenderer.invoke('asset:upload', payload),
  replaceBlockAttachment: (blockId, expectedSource, payload) => ipcRenderer.invoke('asset:replaceBlock', blockId, expectedSource, payload),
  openExternalLink: href => ipcRenderer.invoke('link:openExternal', href),
  openAsset: (sourceUrl: string) => ipcRenderer.invoke('asset:open', sourceUrl),
  downloadAsset: (sourceUrl) => ipcRenderer.invoke('asset:download', sourceUrl),
  copyImageAt: (x, y) => ipcRenderer.invoke('clipboard:copyImageAt', x, y),
  copyImage: (png) => ipcRenderer.invoke('clipboard:copyImage', png),
  importWorkspaceFolder: () => ipcRenderer.invoke('io:importWorkspace'),
  exportWorkspaceMarkdown: () => ipcRenderer.invoke('io:exportWorkspace'),
  exportPageMarkdown: (pageId: string, defaultFilename?: string) =>
    ipcRenderer.invoke('io:exportPageMarkdown', pageId, defaultFilename),
  createBackup: () => ipcRenderer.invoke('io:createBackup'),
  getPageHistory: (pageId: string, limit?: number) =>
    ipcRenderer.invoke('page:history', pageId, limit),
  listPageSnapshots: (pageId: string) => ipcRenderer.invoke('page:listSnapshots', pageId),
  createPageSnapshot: (pageId: string, label?: string) => ipcRenderer.invoke('page:createSnapshot', pageId, label),
  restorePageSnapshot: (pageId: string, snapshotId: string) =>
    ipcRenderer.invoke('page:restoreSnapshot', pageId, snapshotId),
  deletePageSnapshot: (pageId: string, snapshotId: string) =>
    ipcRenderer.invoke('page:deleteSnapshot', pageId, snapshotId),
  openLocalPath: (targetPath: string) => ipcRenderer.invoke('shell:openPath', targetPath),
  listWorkspaceFonts: () => ipcRenderer.invoke('font:list'),
  importWorkspaceFont: (filename, bytes) => ipcRenderer.invoke('font:import', filename, bytes),
  listCssSnippets: () => ipcRenderer.invoke('snippets:list'),
  setCssSnippetEnabled: (filename, enabled) => ipcRenderer.invoke('snippets:setEnabled', filename, enabled),
  createStarterCssSnippet: () => ipcRenderer.invoke('snippets:createStarter'),
  openCssSnippetsFolder: () => ipcRenderer.invoke('snippets:openFolder'),
  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  setPluginsSafeMode: (safeMode) => ipcRenderer.invoke('plugins:setSafeMode', safeMode),
  setPluginEnabled: (pluginId, enabled) => ipcRenderer.invoke('plugins:setEnabled', pluginId, enabled),
  createStarterPlugin: () => ipcRenderer.invoke('plugins:createStarter'),
  deletePlugin: (pluginId) => ipcRenderer.invoke('plugins:delete', pluginId),
  openPluginsFolder: () => ipcRenderer.invoke('plugins:openFolder'),
  checkForUpdates: (repoOverride) => ipcRenderer.invoke('app:checkForUpdates', repoOverride),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:openExternal', url),
  getAiConfig: () => ipcRenderer.invoke('ai:getConfig'),
  saveAiConfig: (config) => ipcRenderer.invoke('ai:saveConfig', config),
  fetchAiModels: (config) => ipcRenderer.invoke('ai:fetchModels', config),
  testAiConnection: (config) => ipcRenderer.invoke('ai:testConnection', config),
  stopAi: id => ipcRenderer.invoke('ai:stop', id),
  onAiProgress: listener => {
    const handler = (_event: Electron.IpcRendererEvent, id: string, progress: AiProgress) => listener(id, progress)
    ipcRenderer.on('ai:progress', handler)
    return () => ipcRenderer.removeListener('ai:progress', handler)
  },
  aiComplete: (request) => ipcRenderer.invoke('ai:complete', request),
  getMcpSetupInfo: () => ipcRenderer.invoke('ai:getMcpSetupInfo'),
  getKvState: (key) => ipcRenderer.invoke('kv:get', key),
  setKvState: (key, value) => ipcRenderer.invoke('kv:set', key, value),
  windowControl: (action: WindowControlAction) => ipcRenderer.invoke('window:control', action),
  isWindowFullScreen: () => ipcRenderer.invoke('window:isFullScreen'),
  onWindowFullScreenChanged: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, fullScreen: boolean) => listener(fullScreen)
    ipcRenderer.on('window:fullscreenChanged', handler)
    return () => ipcRenderer.removeListener('window:fullscreenChanged', handler)
  },
  onWorkspaceChanged: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: WorkspaceChangeEvent) => {
      listener(payload)
    }
    ipcRenderer.on('workspace:changed', handler)
    return () => {
      ipcRenderer.removeListener('workspace:changed', handler)
    }
  },
  onShortcutCommand: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, command: string) => {
      listener(command)
    }
    ipcRenderer.on('app:shortcut', handler)
    return () => {
      ipcRenderer.removeListener('app:shortcut', handler)
    }
  }
}

contextBridge.exposeInMainWorld('topia', api)
