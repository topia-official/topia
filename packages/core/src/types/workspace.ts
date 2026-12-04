import type { BlockRecord } from './block.js'
import type { ViewType } from './collection.js'

export interface SpaceRecord {
  id: string
  name: string
  icon?: string
  pages: string[]
  alive: boolean
  version: number
  created_time: number
  last_edited_time: number
}

export interface CommentRecord {
  id: string
  block_id: string
  parent_comment_id?: string
  text: string
  resolved: boolean
  alive: boolean
  version: number
  created_time: number
  last_edited_time: number
}

export interface AssetRecord {
  /** Absent provenance on records created before import support is represented as null. */
  author?: import('./transaction.js').TransactionAuthor | null
  id: string
  hash: string
  filename: string
  mime_type: string
  size_bytes: number
  relative_path: string
  created_time: number
}

export interface PageTreeNode {
  id: string
  title: string
  icon?: string
  type: BlockRecord['type']
  parent_id: string
  is_favorite: boolean
  page_locked?: boolean
  has_children: boolean
  children: PageTreeNode[]
  databaseViews?: DatabaseSidebarView[]
}

export interface DatabaseSidebarView {
  id: string
  name: string
  type: ViewType
  pinned: boolean
}

export interface PinnedDatabaseView extends DatabaseSidebarView {
  blockId: string
  databaseTitle: string
}

export interface BreadcrumbItem {
  id: string
  title: string
  icon?: string
}

export interface TabPageMetadata extends Omit<BreadcrumbItem, 'id'> {
  databaseViews?: DatabaseSidebarView[]
}

export interface PageBacklink extends BreadcrumbItem {
  blockId?: string
}

export interface CreateReferencedSubpageInput {
  parentPageId: string
  sourceBlockId: string
  from: number
  to: number
  expectedText: string
}

export interface PageCreationDestination {
  type: 'space' | 'page' | 'database'
  id: string
}

export interface PageCreationLocation extends PageCreationDestination {
  title: string
  path: string[]
  icon?: string
}

export interface CreateReferencedPageInput extends CreateReferencedSubpageInput {
  destination?: PageCreationDestination
}

export interface CreateReferencedSubpageResult {
  pageId: string
  source: BlockRecord
  caret: number
}

export interface SearchOptions {
  titleOnly?: boolean
  withinPageId?: string
  recentOnly?: boolean
}

export interface TrashedPage extends BlockRecord {
  originalPath: string[]
}

export interface SearchHit {
  blockId: string
  pageId: string
  pageTitle: string
  pageIcon?: string
  pagePath?: string[]
  blockType: BlockRecord['type']
  snippet: string
  lastVisitedTime?: number
  lastEditedTime: number
}

export interface TabItemState {
  id: string
  pageId: string
  history: string[]
  historyIndex: number
  selectedDatabaseViews?: Record<string, string>
  dateViewAnchors?: Record<string, string>
}

export interface TabSessionState {
  tabs: TabItemState[]
  activeTabId: string
  sidebarWidth: number
  sidebarCollapsed: boolean
  theme: 'system' | 'light' | 'dark'
}

export interface WorkspaceSnapshot {
  workspacePath: string
  spaces: SpaceRecord[]
  favorites: PageTreeNode[]
  pinnedDatabaseViews: PinnedDatabaseView[]
  trashCount: number
  canUndo: boolean
  canRedo: boolean
}

export interface BlockSubtree {
  root: BlockRecord
  blocks: Record<string, BlockRecord>
}
