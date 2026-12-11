import { getColumnAggregationOptions } from './column-aggregation.js'
import { audioMimeType, imageMimeType, mediaBlockKind, mediaColumnLayout, pdfMimeType, videoMimeType } from '../media.js'
import { isDeepStrictEqual } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { SqliteDatabase } from '../db/database.js'
import { initializeSchema } from '../db/schema.js'
import { localToday, isCalendarDay } from './calendar-endpoints.js'
import { lastDueTemplateDay, nextTemplateDay, readTemplateRepeat } from './database-template-repeat.js'
import { readFormulaDate } from './formula-dates.js'
import {
  HEADING_TYPES,
  SYNCED_REFERENCE_PREFIX,
  SYNCED_REFERENCE_PREFIXES,
  headingLevel,
  isToggleBlock,
  literalTogglePrefix,
  pageMentionLabel,
  plainTextToRichText,
  richTextToPlainText,
  type BlockSelectionCommand,
  type BlockFormat,
  type BlockDropPlacement,
  type BlockProperties,
  type BlockRecord,
  type BlockType,
  type DatabaseTemplateRepeat,
  type ClipboardParagraph,
  type TextFormatMark,
  type TextFormatMode,
  type TextFormatRange,
  type ParentTable,
  type RichText,
  type SlashBlockFormatInput,
  type SimpleTableEdit
} from '../types/block.js'
import { MAX_PINNED_RECORD_PROPERTIES, DATABASE_VIEW_REFERENCE_PREFIX, DATABASE_VIEW_REFERENCE_PREFIXES, canGroupTableBy, canGroupBoardBy, getBoardGroupingProperty, getBoardSubgroupProperty, getBoardGroups, getBoardRowGroups, canApplyTemplateToRecord, getDatabaseSubItems, subItemParentId, getRecordPropertyLayout, isRecordPropertyVisibility, canDuplicateDatabaseProperty } from '../types/collection.js'
import { FORM_QUESTION_TYPES, getGalleryPreviewSource, getViewPropertyLayout, supportsViewPropertyLayout, TIMELINE_SCALES } from '../types/collection.js'
import { getDatabaseDependencies, getDependencyScheduling, isDependencyScheduling, subItemViewKind, taskDependencyIds } from '../types/collection.js'
import { canGroupChartBy, canMeasureChart, canUseChartDateUnit, CHART_DATE_UNITS, CHART_KINDS, CHART_METRICS, CHART_SORTS } from '../types/collection.js'
import type {
  DatabaseViewPastePlacement,
  InsertLinkedDatabaseInput,
  LinkedDatabaseSource,
  CollectionRecord,
  CollectionViewRecord,
  DatabaseButtonConfig,
  DatabaseAttachmentInfo,
  DatabaseAttachmentInput,
  DatabaseColorRule,
  DatabaseFormSettings,
  DatabaseFormPropertyInput,
  DatabaseCellChange,
  DatabaseCellUpdateOptions,
  DatabaseOptionEdit,
  DatabasePeekMode,
  RecordPropertyLayoutEdit,
  DatabasePropertyPlacement,
  DatabaseRowCreationOptions,
  DatabaseRowMovePreview,
  FilterGroup,
  SortRule,
  TableGrouping,
  TableGroupingPatch,
  BoardSettingsEdit,
  BoardSubgroupMove,
  GalleryLayoutEdit,
  GalleryContentPreview,
  CalendarLayoutEdit,
  TimelineLayoutEdit,
  ChartLayoutEdit,
  RollupConfiguration,
  DatabaseBundle,
  DatabaseDependencies,
  DependencyScheduling,
  DatabaseSubItems,
  SubItemViewEdit,
  PropertySchema,
  PropertyType,
  ViewType,
  ViewPropertyEdit
} from '../types/collection.js'
import type { Operation, TransactionAuthor, TransactionInput, TransactionRecord } from '../types/transaction.js'
import type {
  AssetRecord,
  BlockSubtree,
  BreadcrumbItem,
  CommentRecord,
  CreateReferencedSubpageInput,
  CreateReferencedPageInput,
  CreateReferencedSubpageResult,
  PageCreationDestination,
  PageCreationLocation,
  PageBacklink,
  PageTreeNode,
  DatabaseSidebarView,
  TabPageMetadata,
  PinnedDatabaseView,
  SearchHit,
  SearchOptions,
  TrashedPage,
  SpaceRecord,
  WorkspaceSnapshot
} from '../types/workspace.js'
import { workspaceFontMimeType, type WorkspaceFont } from '../inline-fonts.js'
import { AssetStore, type PutAssetInput } from './asset-store.js'
import { WorkspaceEventBus, type ChangeListener } from './event-bus.js'
import { simpleTableData } from './simple-table-data.js'
import { isSimpleTableColor, MAX_SIMPLE_TABLE_GROWTH, simpleTableAnchors, simpleTableCell, simpleTableCellColors,
  simpleTableGrid, simpleTableRect, simpleTableTrackGroups, tableRectsIntersect } from './simple-table-grid.js'
import { validateViewFilter } from './validate-view-filter.js'
import { canUseOptionColors, readDatabaseColorRules, supportsConditionalColors } from './database-conditional-color.js'
import { defaultDatabaseForm, missingFormAnswer, readDatabaseForm, validateDatabaseForm } from './database-form.js'
import { applyTableOrder } from './database-query.js'
import { rewriteFormulaPropertyReferences, validateFormula } from './formula-engine.js'
import { canRollupTarget, getRollupAggregationOptions } from './column-aggregation.js'
import { isConvertiblePropertyType, planPropertyConversion, type PropertyConversionResult } from './property-conversion.js'
import { assertConversionDependencies } from './property-conversion-dependencies.js'
import { appendDatabaseOption, editOptionSchema, editOptionFilter, planPastedChoices, replaceOptionValue } from './database-option.js'
import { normalizeBatchCell } from './batch-cell.js'
import { externalAttachmentUrl, localAttachmentId, readDatabaseAttachments } from './database-attachments.js'
import { normalizeDatabaseButton } from './database-button.js'
import { planDependencyDateShifts } from './dependency-scheduling.js'
import { planDatabaseRowCells } from './database-row-move.js'
import { isBatchConversionSource, isBatchConversionTarget, isParagraphType, isValidClipboardParagraphFormat } from './clipboard-paragraph.js'
import { escapeSearchLike, searchHighlights, searchTermPattern, searchTerms } from './search-query.js'
import { validTextOffset } from './text-offset.js'
import { sliceRichText } from './rich-text-draft.js'
import { pageMentionTrigger } from '../page-mention-trigger.js'
import { isWorkspaceAssetUrl } from '../asset-url.js'
import { parseWorkspaceLink, type ResolvedWorkspaceLink } from '../workspace-link.js'
import { planSelectionMoves, selectedBlockRoots, selectedBlockRuns } from './block-selection-command.js'
import { planDuplicateBlocks } from './duplicate-blocks.js'
import { planTextFormatting } from './format-text-ranges.js'
import { normalizePaste, planTextReplacement } from './replace-text-range.js'
import { TransactionEngine } from './transaction-engine.js'

function collectionRelations(collection: CollectionRecord): PropertySchema[] {
  return Object.values(collection.schema).filter(prop => prop.type === 'relation' && prop.relation?.collection_id)
}

type TaskRelationRole = Pick<NonNullable<PropertySchema['relation']>, 'sub_item_role' | 'dependency_role'>

function taskRelationPair(collection: CollectionRecord, first: [string, TaskRelationRole], second: [string, TaskRelationRole]) {
  const firstId = 'rel_' + randomUUID()
  const secondId = 'rel_' + randomUUID()
  const names = new Set(Object.values(collection.schema).map(property => property.name.trim().toLowerCase()))
  const property = (id: string, mirror: string, [base, role]: [string, TaskRelationRole]): PropertySchema => {
    let name = base
    for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = base + ' ' + suffix
    names.add(name.toLowerCase())
    return { id, name, type: 'relation', relation: { collection_id: collection.id, dual_property: true, synced_property_id: mirror, ...role } }
  }
  return [property(firstId, secondId, first), property(secondId, firstId, second)] as const
}

function datePropertyForView(schema: CollectionRecord['schema'], ...preferredIds: (string | undefined)[]): PropertySchema {
  for (const id of preferredIds) {
    if (id && schema[id]?.type === 'date') return schema[id]
  }
  const properties = Object.values(schema)
  const existing = properties.find(property => property.type === 'date')
  if (existing) return existing
  const names = new Set(properties.map(property => property.name.trim().toLowerCase()))
  let name = 'Date'
  for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = 'Date ' + suffix
  return { id: randomUUID(), name, type: 'date' }
}

function makeStatusProperty(id = 'status', name = 'Status'): PropertySchema {
  return {
    id, name, type: 'status',
    options: [
      { id: 'not_started', value: 'Not started', color: 'gray' },
      { id: 'in_progress', value: 'In progress', color: 'blue' },
      { id: 'done', value: 'Done', color: 'green' }
    ],
    groups: [
      { id: 'g_todo', name: 'To-do', color: 'gray', optionIds: ['not_started'] },
      { id: 'g_progress', name: 'In progress', color: 'blue', optionIds: ['in_progress'] },
      { id: 'g_complete', name: 'Complete', color: 'green', optionIds: ['done'] }
    ]
  }
}

function boardPropertyForView(schema: CollectionRecord['schema'], preferredId?: string): PropertySchema {
  const preferred = preferredId && Object.hasOwn(schema, preferredId) ? schema[preferredId] : undefined
  if (preferred && canGroupBoardBy(preferred)) return preferred
  const properties = Object.values(schema)
  const existing = properties.find(property => property.type === 'status') ?? getBoardGroupingProperty(schema)
  if (existing) return existing
  const names = new Set(properties.map(property => property.name.trim().toLowerCase()))
  let name = 'Status'
  for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = 'Status ' + suffix
  return makeStatusProperty(Object.hasOwn(schema, 'status') ? randomUUID() : 'status', name)
}

function propertyLossToken(
  collectionId: string, source: PropertySchema, target: PropertyType, atRisk: readonly { id: string; raw: unknown }[]
): string {
  const rows = [...atRisk].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  // Object key order is immaterial. Array order, value types and record identity are significant.
  const payload = JSON.stringify([collectionId, source, target, rows], (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value
  )
  return createHash('sha256').update(payload).digest('hex')
}

export interface TopiaEngineOptions {
  workspaceDir: string
  inMemory?: boolean
  seedDefaultWorkspace?: boolean
}

export interface CreatePageInput {
  parentId: string
  parentTable: ParentTable
  title?: string
  icon?: string
  cover?: string
  afterId?: string
  beforeId?: string
  author?: TransactionAuthor
}

export interface CreateBlockInput {
  parentId: string
  parentTable?: ParentTable
  type: BlockType
  title?: string
  properties?: BlockProperties
  format?: BlockFormat
  afterId?: string
  beforeId?: string
  author?: TransactionAuthor
}

export interface CreateSimpleTableInput {
  parentId: string
  beforeId?: string
  afterId?: string
  replaceBlockId?: string
}

export interface MoveBlockInput {
  blockId: string
  targetParentId: string
  targetParentTable: ParentTable
  afterId?: string
  beforeId?: string
  expandToggle?: boolean
  author?: TransactionAuthor
}

export interface CreateDatabaseInput {
  parentId: string
  parentTable: ParentTable
  name?: string
  icon?: string
  inline?: boolean
  /** Seed the optional example task template when no schema is supplied. */
  withExamples?: boolean
  schema?: Record<string, PropertySchema>
  initialViewType?: ViewType
  afterId?: string
  beforeId?: string
  author?: TransactionAuthor
}

export type { BlockSubtree }

export class TopiaEngine {
  readonly workspaceDir: string
  readonly db: SqliteDatabase
  readonly eventBus: WorkspaceEventBus
  readonly tx: TransactionEngine
  readonly assets: AssetStore

  constructor(options: TopiaEngineOptions) {
    this.workspaceDir = resolve(options.workspaceDir)
    mkdirSync(this.workspaceDir, { recursive: true })
    mkdirSync(join(this.workspaceDir, 'snapshots'), { recursive: true })

    const dbPath = options.inMemory ? ':memory:' : join(this.workspaceDir, 'workspace.sqlite')
    this.db = new SqliteDatabase(dbPath)
    initializeSchema(this.db)

    this.eventBus = new WorkspaceEventBus()
    this.tx = new TransactionEngine(this.db, this.eventBus)
    this.tx.initializeSimpleTableSearch()
    this.tx.initializePageMentions()
    this.assets = new AssetStore(this.db, this.workspaceDir)

    if (options.seedDefaultWorkspace !== false) {
      this.ensureDefaultWorkspace()
    }
  }

  subscribe(listener: ChangeListener): () => void {
    return this.eventBus.subscribe(listener)
  }

  commit(input: TransactionInput): TransactionRecord {
    return this.tx.commit(input)
  }

  undo(): TransactionRecord | undefined {
    return this.tx.undo()
  }

  redo(): TransactionRecord | undefined {
    return this.tx.redo()
  }

  getRecentTransactions(limit = 50): TransactionRecord[] {
    return this.tx.getRecentTransactions(limit)
  }

  getPageHistory(pageId: string, limit = 50): TransactionRecord[] {
    return this.tx.getPageHistory(pageId, limit)
  }

  getSpaces(): SpaceRecord[] {
    const rows = this.db.all<{
      id: string
      name: string
      icon: string | null
      pages: string
      alive: number
      version: number
      created_time: number
      last_edited_time: number
    }>('SELECT * FROM spaces WHERE alive = 1 ORDER BY created_time ASC')

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      icon: row.icon ?? undefined,
      pages: JSON.parse(row.pages) as string[],
      alive: row.alive === 1,
      version: row.version,
      created_time: row.created_time,
      last_edited_time: row.last_edited_time
    }))
  }

  renameSpace(spaceId: string, name: string): void {
    const space = this.tx.getRecord<SpaceRecord>('space', spaceId)
    const title = typeof name === 'string' ? name.trim() : ''
    if (!space?.alive) throw new Error('找不到工作区')
    if (!title || title.length > 80) throw new Error('请输入 1 至 80 个字符的工作区名称')
    if (title === space.name) return
    this.tx.commit({ author: 'user', label: 'Rename workspace',
      operations: [{ table: 'space', id: spaceId, path: ['name'], command: 'set', args: title }] })
  }

  setSpaceIcon(spaceId: string, icon: string): void {
    const space = this.tx.getRecord<SpaceRecord>('space', spaceId)
    if (!space?.alive) throw new Error('找不到工作区')
    if (typeof icon !== 'string' || icon.length > 2048) throw new Error('工作区头像无效')
    const value = icon.trim()
    if (value === (space.icon ?? '')) return
    this.tx.commit({ author: 'user', label: 'Change workspace icon', operations: [
      { table: 'space', id: spaceId, path: ['icon'], ...(value ? { command: 'set', args: value } : { command: 'delete' }) }
    ] })
  }

  getBlock(id: string): BlockRecord | undefined {
    return this.tx.getRecord<BlockRecord>('block', id)
  }

  getBlockSubtree(rootId: string, scope: 'full' | 'page' = 'full'): BlockSubtree | undefined {
    const root = this.getBlock(rootId)
    if (!root) return undefined

    const blocks: Record<string, BlockRecord> = { [root.id]: root }
    const seen = new Set([root.id])
    let level = [root]
    while (level.length) {
      const next = new Set<string>()
      for (const block of level) {
        if (scope === 'page' && block !== root && (block.type === 'page' || block.type === 'collection_view_page')) continue
        for (const id of block.content) if (!seen.has(id)) next.add(id)
        const source = block.type === 'synced_reference' && block.format.synced_source_id
        if (source && !seen.has(source)) next.add(source)
      }
      if (!next.size) break
      for (const id of next) seen.add(id)
      level = this.tx.getLiveBlocks([...next])
      for (const block of level) blocks[block.id] = block
    }
    return { root, blocks }
  }

  getPageTree(spaceId?: string): PageTreeNode[] {
    const spaces = this.getSpaces()
    const targetSpace = spaceId ? spaces.find((s) => s.id === spaceId) : spaces[0]
    if (!targetSpace) return []

    // Drive indexed block lookups from the ordered IDs, skipping the payload of paragraph leaves.
    const readChildren = this.db.prepare(`
      SELECT b.id, b.type, b.content,
             CASE WHEN b.type IN ('page', 'collection_view_page') THEN b.properties END AS properties,
             CASE WHEN b.type IN ('page', 'collection_view_page') THEN b.format END AS format
      FROM json_each(?) AS child CROSS JOIN blocks AS b ON b.id = child.value
      WHERE b.alive = 1 AND b.parent_id = ? AND b.parent_table = ?
        AND (b.content <> '[]' OR b.type IN ('page', 'collection_view_page'))
      ORDER BY child.key
    `)
    const readViews = this.databaseSidebarViewReader()
    const visited = new Set<string>()
    const appendChildren = (
      content: string, parentId: string, parentTable: ParentTable, nodes: PageTreeNode[]
    ): void => {
      if (content === '[]') return
      const rows = readChildren.all(content, parentId, parentTable) as {
        id: string; type: BlockType; content: string; properties: string | null; format: string | null
      }[]
      for (const row of rows) {
        if (visited.has(row.id)) continue
        visited.add(row.id)
        if (row.type !== 'page' && row.type !== 'collection_view_page') {
          appendChildren(row.content, row.id, 'block', nodes)
          continue
        }
        const children: PageTreeNode[] = []
        appendChildren(row.content, row.id, 'block', children)
        const properties = JSON.parse(row.properties!) as BlockProperties
        const format = JSON.parse(row.format!) as BlockFormat
        const databaseViews = row.type === 'collection_view_page' ? readViews(row.id, format) : undefined
        nodes.push({
          id: row.id,
          title: richTextToPlainText(properties.title) || 'Untitled',
          icon: format.page_icon,
          type: row.type,
          parent_id: parentId,
          is_favorite: Boolean(format.is_favorite),
          ...(format.page_locked && { page_locked: true }),
          has_children: children.length > 0,
          children,
          ...(databaseViews?.length ? { databaseViews } : {})
        })
      }
    }

    const roots: PageTreeNode[] = []
    appendChildren(JSON.stringify(targetSpace.pages), targetSpace.id, 'space', roots)
    return roots
  }

  private databaseSidebarViewReader() {
    const statement = this.db.prepare(`
      SELECT v.id, v.name, v.type, json_extract(v.format, '$.sidebar_pin.blockId') AS pin_owner
      FROM collection_views v
      JOIN collections c ON c.id = v.collection_id AND c.alive = 1
      LEFT JOIN json_each(?) AS entry ON entry.value = v.id
      WHERE v.collection_id = ? AND v.alive = 1 AND (? OR entry.value IS NOT NULL)
      ORDER BY entry.key, v.created_time, v.id
    `)
    return (blockId: string, format: BlockFormat): DatabaseSidebarView[] => {
      if (!format.collection_id) return []
      const rows = statement.all(JSON.stringify(format.view_ids ?? []), format.collection_id, format.view_ids?.length ? 0 : 1) as
        (Omit<DatabaseSidebarView, 'pinned'> & { pin_owner: string | null })[]
      return rows.map(({ id, name, type, pin_owner }) => ({ id, name, type, pinned: pin_owner === blockId }))
    }
  }

  getFavoritePages(): PageTreeNode[] {
    const rows = this.db.all<{ id: string }>(
      `SELECT id FROM blocks
       WHERE alive = 1
         AND type IN ('page', 'collection_view_page')
         AND json_extract(format, '$.is_favorite') = 1
       ORDER BY last_edited_time DESC`
    )

    const result: PageTreeNode[] = []
    for (const row of rows) {
      const block = this.getBlock(row.id)
      if (!block) continue
      result.push({
        id: block.id,
        title: richTextToPlainText(block.properties.title) || 'Untitled',
        icon: block.format.page_icon,
        type: block.type,
        parent_id: block.parent_id,
        is_favorite: true,
        ...(block.format.page_locked && { page_locked: true }),
        has_children: false,
        children: []
      })
    }
    return result
  }

  private getTrashedPageIds(): { id: string }[] {
    return this.db.all<{ id: string }>(
      `SELECT id FROM blocks
       WHERE alive = 0
         AND (type IN ('page', 'collection_view_page') OR
              (type = 'collection_view' AND COALESCE(json_extract(format, '$.is_linked_view'), 0) = 0))
       ORDER BY last_edited_time DESC`
    )
  }

  getTrashedPages(): TrashedPage[] {
    return this.getTrashedPageIds()
      .map((r) => this.getBlock(r.id))
      .filter((b): b is BlockRecord => Boolean(b))
      .map((page) => {
        const crumbs = this.getBreadcrumbs(page.id)
        const root = this.getBlock(crumbs[0]?.id ?? page.id)
        const space = root && this.tx.getRecord<SpaceRecord>('space', root.parent_id)
        return { ...page, originalPath: [...(space ? [space.name] : []), ...crumbs.slice(0, -1).map(c => c.title)] }
      })
  }

  getBreadcrumbs(pageId: string): BreadcrumbItem[] {
    const crumbs: BreadcrumbItem[] = []
    const visited = new Set<string>()
    let curr = this.getBlock(pageId)

    while (curr && !visited.has(curr.id)) {
      visited.add(curr.id)
      if (curr.type === 'page' || curr.type === 'collection_view_page' || curr.type === 'collection_view') {
        crumbs.unshift({
          id: curr.id,
          title: richTextToPlainText(curr.properties.title) || 'Untitled',
          icon: curr.format.page_icon
        })
      }
      if (curr.parent_table === 'space') break
      const parentId: string | undefined = curr.parent_table === 'collection'
        ? this.tx.getRecord<CollectionRecord>('collection', curr.parent_id)?.parent_id
        : curr.parent_id
      curr = parentId ? this.getBlock(parentId) : undefined
    }

    return crumbs
  }

  getBacklinks(pageId: string): PageBacklink[] {
    const rows = this.db.all<{ source_id: string }>(
      `SELECT l.source_id FROM block_links l JOIN blocks b ON b.id = l.source_id
       WHERE l.target_id = ? ORDER BY b.created_time, b.rowid`,
      pageId
    )
    const pages = new Map<string, PageBacklink>()
    for (const row of rows) {
      const sourceBlock = this.getBlock(row.source_id)
      const ownerId = sourceBlock && this.tx.visibleOwningPageId(sourceBlock)
      if (!ownerId || ownerId === pageId || pages.has(ownerId)) continue
      const owner = ownerId === row.source_id ? sourceBlock : this.getBlock(ownerId)
      if (!owner) continue
      pages.set(ownerId, { id: ownerId, title: richTextToPlainText(owner.properties.title) || 'Untitled',
        icon: owner.format.page_icon, ...(ownerId !== row.source_id ? { blockId: row.source_id } : {}) })
    }
    return [...pages.values()]
  }

  resolveWorkspaceLink(href: string): ResolvedWorkspaceLink | undefined {
    const link = parseWorkspaceLink(href)
    if (!link) return
    return this.db.runInTransaction(() => {
      const anchor = this.getBlock(link.blockId ?? link.pageId)
      const owner = anchor && this.tx.visibleOwningPageId(anchor)
      if (!owner || (!link.blockId && owner !== link.pageId)) return
      const page = owner === anchor?.id ? anchor : this.getBlock(owner)
      if (!page?.alive || (page.type !== 'page' && page.type !== 'collection_view_page')) return
      return { pageId: page.id, title: richTextToPlainText(page.properties.title) || 'Untitled',
        ...(link.blockId && link.blockId !== page.id ? { blockId: link.blockId } : {}) }
    }, 'read')
  }

  getTabPageMetadata(pageIds: string[]): Record<string, TabPageMetadata> {
    return this.db.runInTransaction(() => {
      const entries: Array<[string, TabPageMetadata]> = []
      const readViews = this.databaseSidebarViewReader()
      for (const id of new Set(pageIds)) {
        const page = this.getBlock(id)
        if (!page || !['page', 'collection_view_page', 'collection_view'].includes(page.type) || !this.tx.visibleOwningPageId(page)) continue
        const databaseViews = page.type === 'page' ? undefined : readViews(id, page.format)
        entries.push([id, { title: richTextToPlainText(page.properties.title) || 'Untitled', icon: page.format.page_icon,
          ...(databaseViews?.length ? { databaseViews } : {}) }])
      }
      return Object.fromEntries(entries)
    }, 'read')
  }

  getSnapshot(): WorkspaceSnapshot {
    const spaces = this.getSpaces()
    const favorites = this.getFavoritePages()
    const trashRow = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM blocks
       WHERE alive = 0 AND type IN ('page', 'collection_view_page')`
    )
    return {
      workspacePath: this.workspaceDir,
      spaces,
      favorites,
      pinnedDatabaseViews: this.getPinnedDatabaseViews(),
      trashCount: trashRow?.cnt ?? 0,
      canUndo: this.tx.canUndo,
      canRedo: this.tx.canRedo
    }
  }

  private sidebarViewOwner(blockId: string, view: Pick<CollectionViewRecord, 'id' | 'collection_id'>): BlockRecord | undefined {
    const block = this.getBlock(blockId)
    const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
    if (!block?.alive || !collection?.alive || block.format.collection_id !== view.collection_id ||
        (block.type !== 'collection_view' && block.type !== 'collection_view_page') || !this.linkedDatabasePath(block)) return
    if (block.format.view_ids?.length ? !block.format.view_ids.includes(view.id) : collection.parent_id !== block.id) return
    if (block.format.is_linked_view ? !this.linkedDatabaseOwner(collection) : collection.parent_id !== block.id) return
    return block
  }

  private getPinnedDatabaseViews(): PinnedDatabaseView[] {
    const pins = this.db.all<Pick<CollectionViewRecord, 'id' | 'name' | 'type' | 'collection_id'> & { blockId: string }>(`
      SELECT id, name, type, collection_id, json_extract(format, '$.sidebar_pin.blockId') AS blockId
      FROM collection_views WHERE alive = 1 AND json_type(format, '$.sidebar_pin.blockId') = 'text'
      ORDER BY json_extract(format, '$.sidebar_pin.pinnedAt'), id
    `)
    return pins.flatMap(({ id, name, type, collection_id, blockId }) => {
      const owner = this.sidebarViewOwner(blockId, { id, collection_id })
      return owner ? [{ id, name, type, blockId, pinned: true,
        databaseTitle: richTextToPlainText(owner.properties.title) || 'Untitled' }] : []
    })
  }

  setDatabaseViewSidebarPin(blockId: string, viewId: string, pinned: boolean): void {
    if (typeof pinned !== 'boolean') throw new Error('Expected a sidebar pin state')
    this.tx.runCommand('user', pinned ? 'Pin database view' : 'Unpin database view', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || !this.sidebarViewOwner(blockId, view)) throw new Error('Database view unavailable')
      if ((view.format.sidebar_pin?.blockId === blockId) === pinned) return
      this.tx.commit({ operations: [{ table: 'collection_view', id: viewId, path: ['format', 'sidebar_pin'],
        ...(pinned ? { command: 'set', args: { blockId, pinnedAt: Date.now() } } : { command: 'delete' }) }] })
    })
  }

  createPage(input: CreatePageInput): BlockRecord {
    const id = randomUUID()
    const now = Date.now()
    const block: BlockRecord = {
      id,
      type: 'page',
      parent_id: input.parentId,
      parent_table: input.parentTable,
      content: [],
      properties: {
        title: plainTextToRichText(input.title ?? '')
      },
      format: {
        ...(input.icon ? { page_icon: input.icon } : {}),
        ...(input.cover ? { page_cover: input.cover } : {})
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const parentListPath = input.parentTable === 'space' ? ['pages'] : ['content']
    const ops: Operation[] = [
      { table: 'block', id, path: [], command: 'set', args: block },
      {
        table: input.parentTable === 'space' ? 'space' : 'block',
        id: input.parentId,
        path: parentListPath,
        command: input.beforeId ? 'listBefore' : 'listAfter',
        args: input.beforeId ? { id, before: input.beforeId } : { id, after: input.afterId }
      }
    ]

    this.tx.commit({
      author: input.author ?? 'user',
      label: `Create page "${input.title || 'Untitled'}"`,
      operations: ops
    })

    return this.getBlock(id)!
  }

  createReferencedSubpage(input: CreateReferencedSubpageInput): CreateReferencedSubpageResult {
    return this.createReferencedPage(input)
  }

  createReferencedPage(input: CreateReferencedPageInput): CreateReferencedSubpageResult {
    const { parentPageId, sourceBlockId, from, to, expectedText, destination } = input
    const { pageId, caret } = this.tx.runGrouped('user', 'Create referenced page', () => {
      const parent = this.getBlock(parentPageId)
      const source = this.getBlock(sourceBlockId)
      if (!parent?.alive || parent.format.page_locked || !['page', 'collection_view_page'].includes(parent.type) ||
          this.tx.visibleOwningPageId(parent) !== parent.id) throw new Error('当前页面已不可编辑')
      const owner = source && this.tx.visibleOwningPageId(source)
      if (!source?.alive || !isParagraphType(source.type) || !owner || (owner !== parentPageId &&
          (this.getBlock(owner)?.format.page_locked || !this.rendersParagraph(parent, sourceBlockId)))) {
        throw new Error('原段落已离开当前页面')
      }

      const value = source.properties.title ?? []
      const text = richTextToPlainText(value)
      const trigger = pageMentionTrigger(text.slice(0, to))
      const name = trigger?.query.trim()
      if (text !== expectedText || !validTextOffset(text, from) || !validTextOffset(text, to) || from >= to ||
          !name || trigger?.prefix === '@' || trigger?.from !== from ||
          sliceRichText(value, from, to).some(([, marks]) => marks?.some(([type]) => ['a', 'c', 'p'].includes(type)))) {
        throw new Error('原段落已变化，请重新输入页面名称')
      }

      const page = this.createPageAtReferenceDestination(parentPageId, name, destination)
      const label = pageMentionLabel(name)
      const trailing = /\s/u.test(text.charAt(to)) ? '' : ' '
      const title: RichText = [...sliceRichText(value, 0, from), [label, [['p', page.id, label]]],
        ...plainTextToRichText(trailing), ...sliceRichText(value, to)]
      this.updateBlockProperties(sourceBlockId, { title })
      return { pageId: page.id, caret: from + label.length + trailing.length }
    })
    return { pageId, caret, source: this.getBlock(sourceBlockId)! }
  }

  private createPageAtReferenceDestination(parentPageId: string, title: string, destination?: PageCreationDestination): BlockRecord {
    if (!destination || (destination.type === 'page' && destination.id === parentPageId)) {
      const page = this.createPage({ parentId: parentPageId, parentTable: 'block', title })
      return this.updateBlockFormat(page.id, { page_inline_parent_id: parentPageId })
    }
    if (destination.type === 'space' && this.tx.getRecord<SpaceRecord>('space', destination.id)?.alive) {
      return this.createPage({ parentId: destination.id, parentTable: 'space', title })
    }
    if (destination.type === 'page') {
      const parent = this.getBlock(destination.id)
      if (parent && this.pageCreationPath(parent)) {
        return this.createPage({ parentId: parent.id, parentTable: 'block', title })
      }
    }
    if (destination.type === 'database') {
      const collection = this.tx.getRecord<CollectionRecord>('collection', destination.id)
      if (collection?.alive && this.linkedDatabaseOwner(collection, true)) {
        const template = this.getLiveDatabaseTemplate(collection, collection.format.default_template_id)
        return template ? this.createDatabaseRowFromTemplate(collection.id, template.id, { initialProperties: { title: plainTextToRichText(title) } }) :
          this.createDatabaseRow(collection.id, {}, title)
      }
    }
    throw new Error('所选位置已不可用，请选择其他位置')
  }

  private rendersParagraph(page: BlockRecord, blockId: string): boolean {
    const pending = [...page.content]
    const seen = new Set<string>()
    while (pending.length) {
      const id = pending.pop()!
      if (id === blockId) return true
      if (seen.has(id)) continue
      seen.add(id)
      const block = this.getBlock(id)
      if (!block?.alive || ['page', 'collection_view_page', 'collection_view'].includes(block.type)) continue
      for (const child of block.content) pending.push(child)
      if (block.type === 'synced_reference' && block.format.synced_source_id) pending.push(block.format.synced_source_id)
    }
    return false
  }

  createSimpleTable(input: CreateSimpleTableInput): BlockRecord {
    const { parentId, beforeId, afterId, replaceBlockId } = input
    return this.tx.runGrouped('user', 'Insert simple table', () => {
      const parent = this.getBlock(parentId)
      if (!parent?.alive) throw new Error('Table parent unavailable')
      const anchors = [beforeId, afterId, replaceBlockId].filter(id => id !== undefined)
      if (anchors.length > 1) throw new Error('Conflicting table placement')
      const anchor = anchors.length ? this.getBlock(anchors[0]!) : undefined
      if (anchors.length && (!anchor?.alive || anchor.parent_id !== parentId ||
        anchor.parent_table !== 'block' || !parent.content.includes(anchor.id))) {
        throw new Error('Table placement is no longer available')
      }

      const format = { table_block_column_order: ['col_1', 'col_2', 'col_3'] }
      let table: BlockRecord
      if (replaceBlockId) {
        if (anchor?.type !== 'text' || anchor.content.length || richTextToPlainText(anchor.properties.title).trim()) {
          throw new Error('Only an empty text block can be replaced by a table')
        }
        table = this.turnBlockInto(replaceBlockId, 'table', 'user', [])
        this.updateBlockFormat(table.id, format)
      } else {
        table = this.createBlock({ type: 'table', parentId, beforeId, afterId, format })
      }
      for (let i = 0; i < 3; i++) this.createBlock({ type: 'table_row', parentId: table.id })
      return this.getBlock(table.id)!
    })
  }

  private simpleTableRows(table: BlockRecord): BlockRecord[] {
    const seen = new Set<string>()
    return table.content.flatMap(id => {
      const row = this.getBlock(id)
      if (!row?.alive) return []
      if (row.type !== 'table_row' || row.parent_table !== 'block' || row.parent_id !== table.id || seen.has(id)) {
        throw new Error('Invalid simple table row')
      }
      seen.add(id)
      return [row]
    })
  }

  editSimpleTable(tableId: string, edit: SimpleTableEdit): BlockRecord {
    const labels = { merge: 'Merge table cells', unmerge: 'Unmerge table cells', deleteRow: 'Delete table row',
      deleteColumn: 'Delete table column', insertRow: 'Insert table row', insertColumn: 'Insert table column',
      resize: 'Resize simple table', clearCells: 'Clear table cells', colorCells: 'Color table cells', setHeader: 'Set table header',
      moveTrack: 'Move table row or column' }
    if (!edit || !Object.hasOwn(labels, edit.type)) throw new Error('Unknown simple table edit')
    return this.tx.runCommand('user', labels[edit.type], () => {
      const table = this.getBlock(tableId)
      if (!table?.alive || table.type !== 'table') throw new Error('Simple table unavailable')
      const rows = this.simpleTableRows(table)
      const grid = simpleTableGrid(table, rows)
      const { rowIds, columns, spans } = grid
      if (edit.type !== 'merge' && edit.type !== 'unmerge') {
        const deleting = edit.type === 'deleteRow' || edit.type === 'deleteColumn'
        if ((!deleting || edit.expectedVersion !== undefined) && table.version !== edit.expectedVersion) {
          throw new Error('The table changed. Try the edit again.')
        }
      }
      if (edit.type === 'setHeader') {
        if ((edit.axis !== 'row' && edit.axis !== 'column') || typeof edit.enabled !== 'boolean' || typeof edit.id !== 'string' ||
            edit.id !== (edit.axis === 'row' ? rowIds[0] : columns[0])) throw new Error('Only the first track can be the header')
        const field = edit.axis === 'row' ? 'table_block_header_row' : 'table_block_header_column'
        return Boolean(table.format[field]) === edit.enabled ? table : this.updateBlockFormat(tableId, { [field]: edit.enabled })
      }
      if (edit.type === 'moveTrack') {
        if ((edit.axis !== 'row' && edit.axis !== 'column') || (edit.side !== 'before' && edit.side !== 'after')) {
          throw new Error('Invalid table move')
        }
        const isRow = edit.axis === 'row'
        const order = isRow ? rowIds : columns
        const from = order.indexOf(edit.id), to = order.indexOf(edit.target)
        if (from < 0 || to < 0) throw new Error('The table move position has changed')
        const groups = simpleTableTrackGroups(grid, edit.axis)
        const source = groups.find(group => from >= group.start && from <= group.end)!
        const target = groups.find(group => to >= group.start && to <= group.end)!
        const gap = edit.side === 'before' ? target.start : target.end + 1
        if (gap >= source.start && gap <= source.end + 1) return table
        const moved = order.slice(source.start, source.end + 1)
        const remaining = [...order.slice(0, source.start), ...order.slice(source.end + 1)]
        const position = gap > source.end ? gap - moved.length : gap
        const reordered = [...remaining.slice(0, position), ...moved, ...remaining.slice(position)]
        if (!isRow) return this.updateBlockFormat(tableId, { table_block_column_order: reordered })

        const live = new Set(rowIds)
        let index = 0
        const content = table.content.map(id => live.has(id) ? reordered[index++] : id)
        this.tx.commit({ operations: [{ table: 'block', id: tableId, path: ['content'], command: 'set', args: content }] })
        return this.getBlock(tableId)!
      }
      if (edit.type === 'insertRow' || edit.type === 'insertColumn') {
        if (edit.side !== 'before' && edit.side !== 'after') throw new Error('Invalid table insertion position')
        const isRow = edit.type === 'insertRow'
        const keys = isRow ? rowIds : columns
        const anchor = keys.indexOf(edit.id)
        if (anchor < 0) throw new Error('The table insertion position has changed')
        const gap = anchor + Number(edit.side === 'after')
        const id = isRow ? this.createBlock({ parentId: tableId, type: 'table_row',
          ...(edit.side === 'before' ? { beforeId: edit.id } : { afterId: edit.id }) }).id : 'col_' + randomUUID()
        const order = [...keys.slice(0, gap), id, ...keys.slice(gap)]
        const merges = spans.map(span => {
          const start = isRow ? span.top : span.left
          const end = isRow ? span.bottom : span.right
          if (gap <= start || gap > end) return span.range
          return { ...span.range, [isRow ? 'rowIds' : 'columnIds']: order.slice(start, end + 2) }
        })
        return this.updateBlockFormat(tableId, { table_block_column_order: isRow ? columns : order, table_block_cell_merges: merges })
      }
      if (edit.type === 'clearCells' || edit.type === 'colorCells') {
        const rect = simpleTableRect(rowIds, columns, edit.range)
        if (!rect) throw new Error('The table selection has changed')
        if (edit.type === 'colorCells' && ((edit.channel !== 'text' && edit.channel !== 'background') ||
          (edit.color !== null && !isSimpleTableColor(edit.color)))) throw new Error('Invalid table cell color')
        const operations: Operation[] = []
        for (const [r, selected] of simpleTableAnchors(grid, rect)) {
          const row = rows[r]
          if (edit.type === 'clearCells') {
            const values = selected.filter(column => simpleTableCell(row, column).length)
            if (values.length) operations.push({ table: 'block', id: row.id, path: ['properties'], command: 'update',
              args: Object.fromEntries(values.map(column => [column, []])) })
            continue
          }
          const colors = new Map(Object.entries(row.format.table_row_cell_colors ?? {}))
          for (const column of selected) {
            const previous = simpleTableCellColors(row, column)
            if (previous[edit.channel] === (edit.color ?? undefined)) continue
            if (edit.color === null) delete previous[edit.channel]
            else previous[edit.channel] = edit.color
            if (previous.text || previous.background) colors.set(column, previous)
            else colors.delete(column)
          }
          const next = Object.fromEntries(colors)
          if (!isDeepStrictEqual(next, row.format.table_row_cell_colors ?? {})) operations.push({ table: 'block', id: row.id,
            path: ['format', 'table_row_cell_colors'], command: colors.size ? 'set' : 'delete', ...(colors.size ? { args: next } : {}) })
        }
        if (operations.length) this.tx.commit({ operations })
        return table
      }
      if (edit.type === 'resize') {
        if (!Number.isSafeInteger(edit.rows) || edit.rows < 1 || edit.rows > rows.length + MAX_SIMPLE_TABLE_GROWTH ||
            !Number.isSafeInteger(edit.columns) || edit.columns < 1 || edit.columns > columns.length + MAX_SIMPLE_TABLE_GROWTH) {
          throw new Error('Invalid table dimensions')
        }
        if (edit.rows === rows.length && edit.columns === columns.length) return table

        const order = columns.slice(0, edit.columns)
        while (order.length < edit.columns) order.push('col_' + randomUUID())
        const merges = spans.filter(span => span.bottom < edit.rows && span.right < edit.columns).map(span => span.range)
        const format: BlockFormat = { table_block_column_order: order, table_block_cell_merges: merges }
        const widths = edit.fittedWidths
        if (widths !== undefined) {
          if (!Array.isArray(widths) || widths.length !== columns.length || columns.some((_, i) => !Number.isFinite(widths[i]) || widths[i] < 1)) {
            throw new Error('Invalid fitted table widths')
          }
          if (edit.columns !== columns.length && table.format.table_block_fit_to_page) {
            format.table_block_fit_to_page = false
            format.table_block_column_widths = Object.fromEntries(columns.slice(0, edit.columns).map((id, i) => [id, widths[i]]))
          }
        }
        if (edit.rows < rows.length) this.batchTrashBlocks(rowIds.slice(edit.rows))
        for (let r = rows.length; r < edit.rows; r++) this.createBlock({ parentId: tableId, type: 'table_row' })
        return this.updateBlockFormat(tableId, format)
      }
      const operations: Operation[] = []
      let order = columns
      let merges = spans.map(span => span.range)
      if (edit.type === 'deleteRow') {
        if (rowIds.length < 2 || !rowIds.includes(edit.id)) throw new Error('Cannot delete this table row')
        merges = merges.filter(range => !range.rowIds.includes(edit.id))
        this.trashBlock(edit.id)
      } else if (edit.type === 'deleteColumn') {
        if (columns.length < 2 || !columns.includes(edit.id)) throw new Error('Cannot delete this table column')
        order = columns.filter(id => id !== edit.id)
        merges = merges.filter(range => !range.columnIds.includes(edit.id))
      } else if ('range' in edit) {
        const rect = simpleTableRect(rowIds, columns, edit.range)
        if (!rect || (rect.top === rect.bottom && rect.left === rect.right)) throw new Error('Select a contiguous range of table cells')
        const intersecting = spans.filter(span => tableRectsIntersect(span, rect))
        const exact = intersecting.find(span => span.top === rect.top && span.bottom === rect.bottom && span.left === rect.left && span.right === rect.right)
        if (edit.type === 'unmerge') {
          if (!exact) throw new Error('This merged cell has changed')
          merges = merges.filter(range => range !== exact.range)
        } else {
          if (exact) return table
          if (intersecting.some(span => span.top < rect.top || span.left < rect.left || span.bottom > rect.bottom || span.right > rect.right)) {
            throw new Error('Include the entire merged cell in the selection')
          }
          merges = merges.filter(range => !intersecting.some(span => span.range === range)).concat(edit.range)
          for (let r = rect.top; r <= rect.bottom; r++) {
            const cleared = columns.slice(rect.left + Number(r === rect.top), rect.right + 1)
              .filter(column => simpleTableCell(rows[r], column).length)
            if (cleared.length) operations.push({ table: 'block', id: rows[r].id, path: ['properties'], command: 'update',
              args: Object.fromEntries(cleared.map(column => [column, []])) })
          }
        }
      } else throw new Error('Missing simple table range')
      operations.push({ table: 'block', id: tableId, path: ['format'], command: 'update', args: {
        table_block_column_order: order, table_block_cell_merges: merges
      } })
      this.tx.commit({ operations })
      return this.getBlock(tableId)!
    })
  }

  createBlock(input: CreateBlockInput): BlockRecord {
    const id = randomUUID()
    const now = Date.now()
    const parentTable: ParentTable = input.parentTable ?? 'block'
    const properties: BlockProperties = {
      ...(input.properties ?? {}),
      ...(input.title !== undefined ? { title: plainTextToRichText(input.title) } : {})
    }

    const block: BlockRecord = {
      id,
      type: input.type,
      parent_id: input.parentId,
      parent_table: parentTable,
      content: [],
      properties,
      format: input.format ?? {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const listCmd = input.beforeId ? 'listBefore' : 'listAfter'
    const listArgs = input.beforeId ? { id, before: input.beforeId } : { id, after: input.afterId }

    const ops: Operation[] = [
      { table: 'block', id, path: [], command: 'set', args: block },
      {
        table: parentTable === 'space' ? 'space' : 'block',
        id: input.parentId,
        path: parentTable === 'space' ? ['pages'] : ['content'],
        command: listCmd,
        args: listArgs
      }
    ]

    this.tx.commit({
      author: input.author ?? 'user',
      label: `Create ${input.type} block`,
      operations: ops
    })

    return this.getBlock(id)!
  }

  updateBlockProperties(
    blockId: string,
    propertiesPatch: BlockProperties,
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    const block = this.getBlock(blockId)
    if (block?.alive && block.type === 'table_row' && block.parent_table === 'block') {
      const table = this.getBlock(block.parent_id)
      if (table?.type === 'table' && table.format.table_block_cell_merges?.length) {
        const { spans } = simpleTableGrid(table, this.simpleTableRows(table))
        for (const { range } of spans) {
          const rowIndex = range.rowIds.indexOf(blockId)
          if (rowIndex < 0) continue
          if (range.columnIds.slice(rowIndex === 0 ? 1 : 0).some(column => Object.hasOwn(propertiesPatch, column))) {
            throw new Error('This table cell has been merged')
          }
        }
      }
    }
    const collection = block?.parent_table === 'collection' ? this.tx.getRecord<CollectionRecord>('collection', block.parent_id) : undefined
    const hierarchy = collection && getDatabaseSubItems(collection)
    if (hierarchy && (Object.hasOwn(propertiesPatch, hierarchy.parent_property) || Object.hasOwn(propertiesPatch, hierarchy.children_property))) {
      throw new Error('Use the parent or sub-item property to change the task hierarchy')
    }
    const dependencies = collection && getDatabaseDependencies(collection)
    if (dependencies && (Object.hasOwn(propertiesPatch, dependencies.predecessor_property) ||
        Object.hasOwn(propertiesPatch, dependencies.successor_property))) {
      throw new Error('Use a dependency relation to link tasks')
    }
    const scheduling = collection && getDependencyScheduling(collection, dependencies)
    if (block?.alive && block.type === 'page' && collection?.alive && !collection.template_pages.includes(blockId) &&
        dependencies?.enabled && scheduling && scheduling.mode !== 'manual' && Object.hasOwn(propertiesPatch, scheduling.date_property)) {
      return this.tx.runCommand(author, 'Reschedule database tasks', () => {
        const live = this.tx.getRecord<CollectionRecord>('collection', collection.id)
        if (!live?.alive) throw new Error('Database unavailable')
        this.liveSubItemRow(live, blockId)
        this.commitScheduledPropertyPatches(live, new Map([[blockId, propertiesPatch]]), author)
        return this.getBlock(blockId)!
      })
    }
    const operations: Operation[] = [
      { table: 'block', id: blockId, path: ['properties'], command: 'update', args: propertiesPatch }
    ]
    if (propertiesPatch.title !== undefined) {
      if (block?.format.collection_id &&
          (block.type === 'collection_view' || block.type === 'collection_view_page')) {
        const collectionId = block.format.collection_id
        operations.push(
          { table: 'collection', id: collectionId, path: ['name'], command: 'set',
            args: richTextToPlainText(propertiesPatch.title) },
          ...this.databaseTitleOperations(collectionId, propertiesPatch.title, blockId)
        )
      }
    }
    this.tx.commit({ author, label: 'Update block content', operations })
    return this.getBlock(blockId)!
  }

  updateBlockFormat(
    blockId: string,
    formatPatch: BlockFormat,
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    const collapsed = formatPatch.toggle_collapsed
    const block = typeof collapsed === 'boolean' && Object.keys(formatPatch).length === 1 ? this.getBlock(blockId) : undefined
    const disclosureOnly = block?.alive && isToggleBlock(block.type)
    const update: Operation = {
      table: 'block',
      id: blockId,
      path: disclosureOnly ? ['format', 'toggle_collapsed'] : ['format'],
      command: disclosureOnly ? 'set' : 'update',
      args: disclosureOnly ? collapsed : formatPatch
    }
    this.tx.commit({
      author,
      label: 'Update block style',
      operations: [update]
    })
    return this.getBlock(blockId)!
  }

  insertTypedDivider(blockId: string): BlockRecord {
    return this.tx.runGrouped('user', 'Insert divider', () => {
      const block = this.getBlock(blockId)
      if (!block?.alive || block.type !== 'text' || block.parent_table !== 'block' ||
          richTextToPlainText(block.properties.title) !== '---') throw new Error('Divider marker has changed')
      // Keep the typing paragraph mounted after the rule so the next keystroke has a caret.
      this.createBlock({ type: 'divider', parentId: block.parent_id, beforeId: blockId })
      return this.updateBlockProperties(blockId, { title: [] })
    })
  }

  turnBlocksInto(blockIds: string[], newType: BlockType): void {
    if (!isBatchConversionTarget(newType)) throw new Error(`Unsupported conversion target: ${newType}`)
    if (!Array.isArray(blockIds)) throw new Error('Expected an array of block IDs')

    this.tx.runCommand('user', `Turn blocks into ${newType}`, () => {
      const operations: Operation[] = []
      for (const id of new Set(blockIds)) {
        if (typeof id !== 'string' || !id) throw new Error('Invalid block ID')
        const block = this.getBlock(id)
        if (!block || !this.tx.visibleOwningPageId(block)) throw new Error(`Missing or trashed block: ${id}`)
        if (block.type === newType) continue
        if (!isBatchConversionSource(block.type)) {
          throw new Error(`Cannot convert block of type ${block.type}`)
        }
        operations.push({ table: 'block', id, path: ['type'], command: 'set', args: newType })
        if (block.format.list_format) {
          operations.push({ table: 'block', id, path: ['format', 'list_format'], command: 'delete' })
        }
        if (newType === 'to_do' && block.properties.checked === undefined) {
          operations.push({ table: 'block', id, path: ['properties', 'checked'], command: 'set', args: [['No']] })
        }
      }
      if (operations.length) this.tx.commit({ operations })
    })
  }

  turnBlockInto(
    blockId: string,
    newType: BlockType,
    author: TransactionAuthor = 'user',
    title?: RichText,
    listFormat?: 'letters'
  ): BlockRecord {
    const letters = newType === 'numbered_list' && listFormat === 'letters'
    this.tx.commit({
      author,
      label: `Turn block into ${newType}`,
      operations: [
        {
          table: 'block',
          id: blockId,
          path: ['type'],
          command: 'set',
          args: newType
        },
        ...(letters ? [{
          table: 'block', id: blockId, path: ['format', 'list_format'], command: 'set', args: 'letters'
        } satisfies Operation] : this.getBlock(blockId)?.format.list_format ? [{
          table: 'block', id: blockId, path: ['format', 'list_format'], command: 'delete'
        } satisfies Operation] : []),
        ...(title === undefined ? [] : [{
          table: 'block', id: blockId, path: ['properties', 'title'], command: 'set', args: title
        } satisfies Operation]),
        ...(title !== undefined && newType === 'to_do' ? [{
          table: 'block', id: blockId, path: ['properties', 'checked'], command: 'set', args: [['No']]
        } satisfies Operation] : [])
      ]
    })
    return this.getBlock(blockId)!
  }

  applySlashBlockFormat({ blockId, from, query, change }: SlashBlockFormatInput): BlockRecord {
    return this.tx.runCommand('user', change.kind === 'color' ? 'Change block color' : 'Convert block', () => {
      const block = this.getBlock(blockId)
      const title = block?.properties.title ?? []
      const plain = richTextToPlainText(title)
      const command = '/' + query
      if (!block?.alive || !isParagraphType(block.type) || !this.tx.visibleOwningPageId(block) ||
          !Number.isSafeInteger(from) || from < 0 || plain.slice(from, from + command.length) !== command) {
        throw new Error('命令所在的块已变化，请重新输入斜杠命令。')
      }
      const rest = [...sliceRichText(title, 0, from), ...sliceRichText(title, from + command.length)]
      if (change.kind === 'type') {
        if (!isBatchConversionTarget(change.value) && !isParagraphType(change.value) && change.value !== 'equation') {
          throw new Error('此块类型无法直接转换。')
        }
        return change.value === block.type ? this.updateBlockProperties(blockId, { title: rest }) :
          this.turnBlockInto(blockId, change.value, 'user', rest)
      }
      if (change.kind !== 'color' || (change.value !== undefined &&
          !isValidClipboardParagraphFormat('text', { block_color: change.value }))) throw new Error('无效的块颜色。')
      this.tx.commit({ operations: [
        { table: 'block', id: blockId, path: ['properties', 'title'], command: 'set', args: rest },
        change.value === undefined
          ? { table: 'block', id: blockId, path: ['format', 'block_color'], command: 'delete' }
          : { table: 'block', id: blockId, path: ['format', 'block_color'], command: 'set', args: change.value }
      ] })
      return this.getBlock(blockId)!
    })
  }

  moveBlock(input: MoveBlockInput): BlockRecord {
    return this.tx.runCommand(input.author ?? 'user', 'Move block', () => this.moveBlockRecord(input))
  }

  private moveBlockRecord(input: MoveBlockInput): BlockRecord {
    const block = this.getBlock(input.blockId)
    if (!block) {
      throw new Error(`Block not found: ${input.blockId}`)
    }

    if (input.targetParentTable === 'space' && block.type !== 'page' && block.type !== 'collection_view_page') {
      throw new Error('Only pages can move to a workspace root')
    }

    const ops: Operation[] = []
    if (input.expandToggle) {
      const target = input.targetParentTable === 'block' ? this.getBlock(input.targetParentId) : undefined
      if (!target?.alive || !isToggleBlock(target.type)) throw new Error('Expected a live toggle drop target')
      if (target.format.toggle_collapsed) {
        ops.push({ table: 'block', id: target.id, path: ['format', 'toggle_collapsed'], command: 'set', args: false })
      }
    }

    // Remove from old parent list
    if (block.parent_table === 'space' || block.parent_table === 'block') {
      ops.push({
        table: block.parent_table === 'space' ? 'space' : 'block',
        id: block.parent_id,
        path: block.parent_table === 'space' ? ['pages'] : ['content'],
        command: 'listRemove',
        args: { id: block.id }
      })
    }

    // Update parent pointer on block
    ops.push({
      table: 'block',
      id: block.id,
      path: [],
      command: 'update',
      args: {
        parent_id: input.targetParentId,
        parent_table: input.targetParentTable
      }
    })

    // Insert into new parent list
    if (input.targetParentTable === 'space' || input.targetParentTable === 'block') {
      const cmd = input.beforeId ? 'listBefore' : 'listAfter'
      const args = input.beforeId
        ? { id: block.id, before: input.beforeId }
        : { id: block.id, after: input.afterId }
      ops.push({
        table: input.targetParentTable === 'space' ? 'space' : 'block',
        id: input.targetParentId,
        path: input.targetParentTable === 'space' ? ['pages'] : ['content'],
        command: cmd,
        args
      })
    }

    this.tx.commit({
      author: input.author ?? 'user',
      operations: ops
    })

    return this.getBlock(input.blockId)!
  }

  trashBlock(blockId: string, author: TransactionAuthor = 'user'): void {
    this.batchTrashBlocks([blockId], author)
  }

  trashCopiedBlocks(rootIds: string[], snapshot: BlockRecord[]): void {
    this.tx.runCommand('user', 'Cut blocks', () => {
      if (!Array.isArray(rootIds) || !rootIds.length || !Array.isArray(snapshot)) throw new Error('Invalid cut selection')
      const expected = new Map(snapshot.map(block => [block.id, block]))
      if (expected.size !== snapshot.length) throw new Error('Duplicate block in cut snapshot')

      const roots = [...new Set(rootIds)].filter(id => {
        const block = expected.get(id)
        if (!block || block.parent_table !== 'block') throw new Error('Invalid cut root')
        return !expected.has(block.parent_id)
      })

      // Check membership as well as liveness. A parent pointer by itself
      // cannot show that a block still appears in the visible page.
      const parents = new Map<string, { block: BlockRecord; children: Set<string> }>()
      let pageId: string | undefined
      for (const id of roots) {
        let child = expected.get(id)!
        const ancestors = new Set<string>()
        while (child.parent_table === 'block') {
          const parentId = child.parent_id
          if (ancestors.has(parentId)) throw new Error('Cycle in cut ancestry')
          ancestors.add(parentId)
          let parent = parents.get(parentId)
          if (!parent) {
            const block = this.getBlock(parentId)
            if (!block?.alive) throw new Error('Cut selection is no longer visible')
            parent = { block, children: new Set(block.content) }
            parents.set(parentId, parent)
          }
          if (!parent.children.has(child.id)) throw new Error('Cut selection is detached')
          child = parent.block
          if (child.type === 'page' || child.type === 'collection_view_page') break
        }
        if (child.type !== 'page' && child.type !== 'collection_view_page') throw new Error('Cut requires a visible page')
        if (pageId && pageId !== child.id) throw new Error('Cut selection spans multiple pages')
        if (!pageId && !this.tx.visibleOwningPageId(child)) throw new Error('Cut selection is no longer visible')
        pageId = child.id
      }

      const pending = roots.slice()
      const reached = new Set<string>()
      const ownedCount = this.db.prepare("SELECT count(*) AS n FROM blocks WHERE parent_id = ? AND parent_table = 'block' AND alive = 1")
      while (pending.length) {
        const id = pending.pop()!
        const saved = expected.get(id)
        const live = this.getBlock(id)
        if (!saved || !live?.alive || live.alive !== saved.alive || reached.has(id) ||
            live.type !== saved.type || live.parent_table !== saved.parent_table || live.parent_id !== saved.parent_id ||
            !isDeepStrictEqual(live.content, saved.content) || !isDeepStrictEqual(live.properties, saved.properties) ||
            !isDeepStrictEqual(live.format, saved.format)) throw new Error('Copied block changed before cut')
        reached.add(id)
        if (ownedCount.get(id)?.n !== live.content.length) throw new Error('Copied block children changed before cut')
        for (const childId of live.content) {
          const child = expected.get(childId)
          if (child?.parent_id !== id || child.parent_table !== 'block') throw new Error('Incomplete cut snapshot')
          pending.push(childId)
        }
      }
      if (!roots.length || reached.size !== expected.size) throw new Error('Unreachable block in cut snapshot')
      this.batchTrashBlocks(roots)
    })
  }

  batchTrashBlocks(blockIds: string[], author: TransactionAuthor = 'user'): void {
    this.tx.runCommand(author, 'Move to trash', () => this.trashBlockTree(blockIds, author))
  }

  private trashBlockTree(blockIds: string[], author: TransactionAuthor): void {
    const selected = new Set(blockIds)
    const targets = new Map<string, string>()
    const collections = new Map<string, CollectionRecord | undefined>()
    const readCollection = (id: string) => {
      if (!collections.has(id)) collections.set(id, this.tx.getRecord<CollectionRecord>('collection', id))
      return collections.get(id)
    }
    for (const id of selected) {
      if (targets.has(id)) continue
      const row = this.getBlock(id)
      const collection = row?.parent_table === 'collection' ? readCollection(row.parent_id) : undefined
      const config = collection && getDatabaseSubItems(collection)
      if (!row?.alive) continue
      let root = id
      if (config && collection && !collection.template_pages.includes(id)) {
        const visited = new Set([id])
        for (let next = subItemParentId(row, config); next && !visited.has(next); ) {
          visited.add(next)
          const parent = this.getBlock(next)
          if (!parent?.alive || parent.parent_table !== 'collection' || parent.parent_id !== collection.id) break
          if (selected.has(next)) root = next
          next = subItemParentId(parent, config)
        }
        for (const child of this.databaseSubItemBranch(row, config)) if (!targets.has(child)) targets.set(child, root)
      } else targets.set(id, id)
    }
    const operations: Operation[] = []
    const deletedTemplates = new Map<string, Set<string>>()
    for (const [id, root] of targets) {
      const block = this.getBlock(id)
      if (!block?.alive) continue
      operations.push({ table: 'block', id, path: ['alive'], command: 'set', args: false })
      if (block.parent_table === 'collection') {
        const collection = readCollection(block.parent_id)
        if (collection?.template_pages.includes(id)) {
          let ids = deletedTemplates.get(collection.id)
          if (!ids) deletedTemplates.set(collection.id, ids = new Set())
          ids.add(id)
        }
      }
      if (root !== id) operations.push({
        table: 'block', id, path: ['format', 'database_subitem_trash_root'], command: 'set', args: root
      })
      if (block.parent_table === 'space' || block.parent_table === 'block') {
        operations.push({
          table: block.parent_table,
          id: block.parent_id,
          path: block.parent_table === 'space' ? ['pages'] : ['content'],
          command: 'listRemove',
          args: { id }
        })
      }
    }
    for (const [collectionId, ids] of deletedTemplates) {
      const current = readCollection(collectionId)?.format.default_template_id
      const path = ['format', 'default_template_id']
      if (typeof current === 'string' && ids.has(current)) {
        operations.push({ table: 'collection', id: collectionId, path, command: 'delete' })
      }
      const views = this.db.all<{ id: string }>(`SELECT id FROM collection_views
        WHERE collection_id = ? AND json_extract(format, '$.default_template_id') IN
          (SELECT value FROM json_each(?))`, collectionId, JSON.stringify([...ids]))
      for (const view of views) operations.push({ table: 'collection_view', id: view.id, path, command: 'delete' })
    }
    if (operations.length) this.tx.commit({ author, label: 'Move to trash', operations })
  }

  restoreBlock(blockId: string, author: TransactionAuthor = 'user'): BlockRecord {
    return this.tx.runCommand(author, 'Restore from trash', () => this.restoreBlockTree(blockId, author))
  }

  private restoreBlockTree(blockId: string, author: TransactionAuthor): BlockRecord {
    const block = this.getBlock(blockId)
    if (!block) throw new Error(`Block not found: ${blockId}`)

    const chain: BlockRecord[] = []
    const visited = new Set<string>()
    let current = block
    let fallback: SpaceRecord | undefined
    while (true) {
      if (visited.has(current.id)) throw new Error('原位置的页面层级有循环，无法还原。')
      chain.push(current)
      visited.add(current.id)
      if (current.parent_table === 'space') {
        if (this.tx.getRecord<SpaceRecord>('space', current.parent_id)?.alive) break
      } else {
        const collection = current.parent_table === 'collection'
          ? this.tx.getRecord<CollectionRecord>('collection', current.parent_id) : undefined
        const parent = this.getBlock(collection?.parent_id ?? current.parent_id)
        if (current.parent_table === 'collection' && (!collection?.alive || !parent ||
            parent.format.collection_id !== collection.id || parent.format.is_linked_view)) {
          throw new Error('原数据库已不可用，记录仍保留在回收站。')
        }
        if (parent) {
          current = parent
          continue
        }
      }
      fallback = this.getSpaces()[0]
      if (!fallback) throw new Error('没有可用于还原的工作区。')
      break
    }

    const ops: Operation[] = []
    if (fallback) {
      ops.push({ table: 'block', id: current.id, path: [], command: 'update',
        args: { parent_id: fallback.id, parent_table: 'space',
          ...(current.type === 'collection_view' && !current.format.is_linked_view && { type: 'collection_view_page' }) } })
    }
    for (const item of chain.reverse()) {
      const { id } = item
      const trashRoot = item.format.database_subitem_trash_root
      if (!item.alive) ops.push({ table: 'block', id, path: ['alive'], command: 'set', args: true })
      if (trashRoot) ops.push({ table: 'block', id, path: ['format', 'database_subitem_trash_root'], command: 'delete' })

      const destination = id === current.id ? fallback : undefined
      const parentTable = destination ? 'space' : item.parent_table
      const parentId = destination?.id ?? item.parent_id
      if (parentTable === 'block' || parentTable === 'space') {
        const space = parentTable === 'space' && this.tx.getRecord<SpaceRecord>('space', parentId)
        const parentList = space ? space.pages : this.getBlock(parentId)?.content
        if (!parentList?.includes(id)) {
          ops.push({ table: parentTable, id: parentId, path: [parentTable === 'space' ? 'pages' : 'content'],
            command: 'listAfter', args: { id } })
        }
      } else if (!item.alive) {
        const descendants = this.db.all<{ id: string }>(
          `SELECT id FROM blocks WHERE alive = 0 AND parent_table = 'collection' AND parent_id = ?
           AND json_extract(format, '$.database_subitem_trash_root') = ?`, parentId, id
        )
        for (const child of descendants) ops.push(
          { table: 'block', id: child.id, path: ['alive'], command: 'set', args: true },
          { table: 'block', id: child.id, path: ['format', 'database_subitem_trash_root'], command: 'delete' }
        )
      }
    }
    if (ops.length) this.tx.commit({ author, label: 'Restore from trash', operations: ops })

    return this.getBlock(blockId)!
  }

  permanentlyDeleteBlock(blockId: string, author: TransactionAuthor = 'user', requireTrashed = false): void {
    this.tx.runGrouped(author, 'Delete permanently', () => {
      const block = this.getBlock(blockId)
      if (!block) return
      if (requireTrashed && block.alive) throw new Error('只能永久删除回收站中的项目')
      this.purgeTrashedBlocks([block.id], author)
    }, false)
  }

  emptyTrash(author: TransactionAuthor = 'user'): void {
    this.tx.runGrouped(author, 'Empty trash', () => {
      this.purgeTrashedBlocks(this.getTrashedPageIds().map(page => page.id), author)
    }, false)
  }

  private purgeTrashedBlocks(roots: string[], author: TransactionAuthor): void {
    if (!roots.length) return
    const blocks = new Map<string, BlockRecord>()
    const collections = new Set<string>()
    const operations: Operation[] = []
    const pending = [...roots]
    const ownedChildren = this.db.prepare("SELECT id FROM blocks WHERE parent_table = 'block' AND parent_id = ?")
    const collectionsFor = this.db.prepare('SELECT id FROM collections WHERE parent_id = ?')
    const rowsFor = this.db.prepare("SELECT id FROM blocks WHERE parent_table = 'collection' AND parent_id = ?")
    const viewsFor = this.db.prepare('SELECT id FROM collection_views WHERE collection_id = ?')
    const commentsFor = this.db.prepare('SELECT id FROM comments WHERE block_id = ?')
    const subItemsFor = this.db.prepare(`
      SELECT id FROM blocks WHERE parent_table = 'collection' AND parent_id = ? AND alive = 0
        AND json_extract(format, '$.database_subitem_trash_root') = ?
    `)
    while (pending.length) {
      const id = pending.pop()!
      if (blocks.has(id)) continue
      const block = this.getBlock(id)
      if (!block) continue
      blocks.set(id, block)
      // Trashing a child removes it from the parent's display order, but it still belongs to the parent.
      for (const child of ownedChildren.all(id) as { id: string }[]) pending.push(child.id)
      if (block.parent_table === 'collection') {
        for (const child of subItemsFor.all(block.parent_id, id) as { id: string }[]) pending.push(child.id)
      }
      for (const { id: collectionId } of collectionsFor.all(id) as { id: string }[]) {
        collections.add(collectionId)
        for (const row of rowsFor.all(collectionId) as { id: string }[]) pending.push(row.id)
        for (const view of viewsFor.all(collectionId) as { id: string }[]) {
          operations.push({ table: 'collection_view', id: view.id, path: [], command: 'delete' })
        }
        operations.push({ table: 'collection', id: collectionId, path: [], command: 'delete' })
      }
    }

    for (const block of blocks.values()) {
      const { id, parent_id: parentId, parent_table: parentTable } = block
      if (parentTable === 'space' && this.tx.getRecord<SpaceRecord>('space', parentId)?.pages.includes(id)) {
        operations.push({ table: 'space', id: parentId, path: ['pages'], command: 'listRemove', args: { id } })
      } else if (parentTable === 'block' && !blocks.has(parentId) && this.getBlock(parentId)?.content.includes(id)) {
        operations.push({ table: 'block', id: parentId, path: ['content'], command: 'listRemove', args: { id } })
      } else if (parentTable === 'collection' && !collections.has(parentId)) {
        const collection = this.tx.getRecord<CollectionRecord>('collection', parentId)
        if (collection?.template_pages.includes(id)) {
          operations.push({ table: 'collection', id: parentId, path: ['template_pages'], command: 'listRemove', args: { id } })
        }
      }
      for (const comment of commentsFor.all(id) as { id: string }[]) {
        operations.push({ table: 'comment', id: comment.id, path: [], command: 'delete' })
      }
      operations.push({ table: 'block', id, path: [], command: 'delete' })
    }

    if (operations.length) this.tx.commit({ author, operations })
    if (blocks.size) this.db.run('DELETE FROM database_template_runs WHERE template_id IN (SELECT value FROM json_each(?))',
      JSON.stringify([...blocks.keys()]))
  }

  toggleFavorite(pageId: string): BlockRecord {
    const page = this.getBlock(pageId)
    if (!page) throw new Error(`Page not found: ${pageId}`)
    return this.updateBlockFormat(pageId, { is_favorite: !page.format.is_favorite })
  }

  convertLiteralToggle(blockId: string): BlockRecord {
    return this.tx.runCommand('user', 'Convert text to toggle', () => {
      const block = this.getBlock(blockId)
      const prefix = block?.alive ? literalTogglePrefix(block) : undefined
      if (!block || !prefix) throw new Error('Block no longer has a toggle marker')
      const title = sliceRichText(block.properties.title ?? [], prefix.length)
      this.turnBlockInto(blockId, prefix.type, 'user', title)

      if (block.parent_table === 'block' && !block.content.some(id => this.getBlock(id)?.alive)) {
        const siblings = this.getBlock(block.parent_id)?.content ?? []
        let afterId: string | undefined
        for (const id of siblings.slice(siblings.indexOf(blockId) + 1)) {
          const sibling = this.getBlock(id)
          if (!sibling?.alive) continue
          if (!['bulleted_list', 'numbered_list', 'to_do'].includes(sibling.type)) break
          this.moveBlock({ blockId: id, targetParentId: blockId, targetParentTable: 'block', afterId })
          afterId = id
        }
      }
      return this.updateBlockFormat(blockId, { toggle_collapsed: true })
    })
  }

  ensureToggleChild(blockId: string): BlockRecord {
    return this.tx.runCommand('user', 'Add toggle content', () => {
      const toggle = this.getBlock(blockId)
      if (!toggle?.alive || !isToggleBlock(toggle.type)) throw new Error('Toggle no longer exists')
      for (const id of toggle.content) {
        const child = this.getBlock(id)
        if (child?.alive) return child
      }
      return this.createBlock({ parentId: blockId, type: 'text' })
    })
  }

  splitBlock(
    blockId: string,
    beforeTitle: RichText,
    afterTitle: RichText,
    newType?: BlockType,
    author: TransactionAuthor = 'user',
    toggleExpanded?: boolean
  ): BlockRecord {
    const block = this.getBlock(blockId)
    if (!block) throw new Error(`Block not found: ${blockId}`)

    // Quick search can temporarily reveal a toggle without changing its saved format.
    const intoToggle = isToggleBlock(block.type) && (toggleExpanded ?? !block.format.toggle_collapsed)
    const level = headingLevel(block.type)
    const continuation = level && richTextToPlainText(afterTitle).trim()
      ? (intoToggle ? HEADING_TYPES[level - 1] : block.type)
      : undefined
    const nextType: BlockType =
      newType ??
      continuation ??
      (block.type === 'bulleted_list' || block.type === 'numbered_list' || block.type === 'to_do' ||
       (block.type === 'toggle' && !intoToggle)
        ? block.type
        : 'text')

    const newId = randomUUID()
    const now = Date.now()
    const newBlock: BlockRecord = {
      id: newId,
      type: nextType,
      parent_id: intoToggle ? block.id : block.parent_id,
      parent_table: intoToggle ? 'block' : block.parent_table,
      content: [],
      properties: {
        title: afterTitle,
        ...(nextType === 'to_do' ? { checked: [['No']] } : {})
      },
      format: {
        ...(nextType === block.type && isToggleBlock(nextType) && !intoToggle && { toggle_collapsed: true }),
        ...(block.type === 'numbered_list' && nextType === block.type && block.format.list_format && { list_format: block.format.list_format })
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const parentTable = newBlock.parent_table === 'space' ? 'space' : 'block'
    const parentPath = parentTable === 'space' ? ['pages'] : ['content']

    this.tx.commit({
      author,
      label: 'Split block',
      operations: [
        {
          table: 'block',
          id: block.id,
          path: ['properties'],
          command: 'update',
          args: { title: beforeTitle }
        },
        { table: 'block', id: newId, path: [], command: 'set', args: newBlock },
        {
          table: parentTable,
          id: newBlock.parent_id,
          path: parentPath,
          command: intoToggle ? 'listBefore' : 'listAfter',
          args: intoToggle ? { id: newId } : { id: newId, after: block.id }
        }
      ]
    })

    return this.getBlock(newId)!
  }

  formatTextRanges(ranges: TextFormatRange[], mark: TextFormatMark, mode: TextFormatMode): void {
    this.tx.runCommand('user', 'Format text ranges', () => {
      const visibleChildren = new Map<string, Set<string>>()
      const operations = planTextFormatting(ranges, mark, mode, id => {
        const block = this.getBlock(id)
        if (!block?.alive || block.parent_table !== 'block') return undefined
        let children = visibleChildren.get(block.parent_id)
        if (!children) {
          const parent = this.getBlock(block.parent_id)
          if (!parent || !this.tx.visibleOwningPageId(parent)) return undefined
          children = new Set(parent.content)
          visibleChildren.set(parent.id, children)
        }
        return children.has(id) ? block : undefined
      })
      if (operations.length) this.tx.commit({ author: 'user', operations })
    })
  }

  replaceTextRange(
    blockIds: string[],
    startOffset: number,
    endOffset: number,
    inserted: string | ClipboardParagraph[],
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    const paragraphs = normalizePaste(inserted)
    const label = paragraphs.length > 1 ? 'Paste paragraphs' : 'Replace text across blocks'
    return this.tx.runCommand(author, label, () => {
      const { tailId, operations } = planTextReplacement(
        id => this.getBlock(id), blockIds, startOffset, endOffset, paragraphs, typeof inserted !== 'string'
      )
      if (!this.tx.visibleOwningPageId(this.getBlock(blockIds[0])!)) throw new Error('Selected page is no longer live')
      this.tx.commit({ author, operations })
      return this.getBlock(tailId)!
    })
  }

  mergeBlocks(
    sourceBlockId: string,
    targetBlockId: string,
    mergedTitle: RichText,
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    const source = this.getBlock(sourceBlockId)
    const target = this.getBlock(targetBlockId)
    if (!source || !target) throw new Error('Source or target block not found')

    const ops: Operation[] = [
      {
        table: 'block',
        id: target.id,
        path: ['properties'],
        command: 'update',
        args: { title: mergedTitle }
      }
    ]

    // Reparent any alive children of source into target
    for (const childId of source.content) {
      ops.push({
        table: 'block',
        id: childId,
        path: [],
        command: 'update',
        args: { parent_id: target.id, parent_table: 'block' }
      })
      ops.push({
        table: 'block',
        id: target.id,
        path: ['content'],
        command: 'listAfter',
        args: { id: childId }
      })
    }

    if (source.parent_table === 'space' || source.parent_table === 'block') {
      ops.push({
        table: source.parent_table === 'space' ? 'space' : 'block',
        id: source.parent_id,
        path: source.parent_table === 'space' ? ['pages'] : ['content'],
        command: 'listRemove',
        args: { id: source.id }
      })
    }
    ops.push({ table: 'block', id: source.id, path: ['alive'], command: 'set', args: false })

    this.tx.commit({
      author,
      label: 'Merge blocks',
      operations: ops
    })

    return this.getBlock(target.id)!
  }

  duplicateBlockAt(sourceId: string, targetId: string, zone: BlockDropPlacement): BlockRecord {
    return this.tx.runGrouped('user', 'Duplicate block at drop target', () => {
      const source = this.getBlock(sourceId)
      const target = this.getBlock(targetId)
      if (!source?.alive || !target?.alive || target.parent_table !== 'block') throw new Error('Invalid drop target')
      if (zone === 'inside' && !isToggleBlock(target.type)) throw new Error('Expected a toggle drop target')
      const copy = this.duplicateBlock(sourceId)
      if (zone === 'left' || zone === 'right') {
        this.wrapBlocksInColumns(targetId, copy.id, zone)
      } else if (zone === 'inside') {
        this.moveBlock({ blockId: copy.id, targetParentTable: 'block', targetParentId: target.id, expandToggle: true })
      } else {
        this.moveBlock({
          blockId: copy.id, targetParentTable: 'block', targetParentId: target.parent_id,
          ...(zone === 'before' ? { beforeId: targetId } : { afterId: targetId })
        })
      }
      return this.getBlock(copy.id)!
    })
  }

  duplicateBlock(blockId: string, author: TransactionAuthor = 'user'): BlockRecord {
    return this.tx.runCommand(author, 'Duplicate block', () => {
      const source = this.getBlock(blockId)
      if (!source?.alive) throw new Error(`Block not found: ${blockId}`)
      const collection = source.parent_table === 'collection'
        ? this.tx.getRecord<CollectionRecord>('collection', source.parent_id) : undefined
      const template = collection?.template_pages.includes(source.id)
      if (collection && source.type === 'page' && !template) {
        return this.duplicateDatabaseRows(collection.id, [blockId], undefined, author)[0]
      }
      const { operations, copies } = planDuplicateBlocks(this, [blockId])
      const copyId = copies.get(blockId)!
      if (source.parent_table === 'space' || source.parent_table === 'block') {
        operations.push({
          table: source.parent_table, id: source.parent_id,
          path: [source.parent_table === 'space' ? 'pages' : 'content'],
          command: 'listAfter', args: { id: copyId, after: source.id }
        })
      }
      if (template && collection) operations.push({
        table: 'collection', id: collection.id, path: ['template_pages'],
        command: 'listAfter', args: { id: copyId, after: blockId }
      })
      this.tx.commit({ author, operations })
      return this.getBlock(copyId)!
    })
  }

  editSelectedBlocks(
    pageId: string, blockIds: string[], command: BlockSelectionCommand, revealedToggleIds?: string[]
  ): string[] {
    const kind = typeof command === 'string' ? command : command?.type
    return this.tx.runCommand('user', `Edit selected blocks (${kind})`, () => {
      const read = (id: string) => this.getBlock(id)
      const page = this.editableSelectionPage(pageId)
      if (revealedToggleIds !== undefined && !Array.isArray(revealedToggleIds)) {
        throw new Error('Expected an array of revealed toggle IDs')
      }
      const revealed = new Set(revealedToggleIds)
      const runs = selectedBlockRuns(read, page, blockIds, revealed)
      const roots = runs.flatMap(run => run.ids)
      if (typeof command !== 'string') {
        if (command?.type === 'drop') return this.dropBlockSelection(page, roots, command, revealed)
        if (command?.type === 'arrangeMedia') {
          const layout = mediaColumnLayout(roots.map(id => read(id)!))
          if (runs.length !== 1 || !layout) throw new Error('Select adjacent images or videos in the same section')
          const { parent } = runs[0]
          const rowLimit = layout === 'videos' ? 2 : 3
          for (let i = 0; i < roots.length - 1;) {
            const remaining = roots.length - i
            const count = rowLimit === 3 && remaining === 4 ? 2 : Math.min(rowLimit, remaining)
            const list = this.createBlock({ parentId: parent.id, beforeId: roots[i], type: 'column_list',
              format: { media_column_layout: layout } })
            for (const blockId of roots.slice(i, i + count)) {
              const column = this.createBlock({ parentId: list.id, type: 'column', format: { column_ratio: 1 / count } })
              this.moveBlock({ blockId, targetParentId: column.id, targetParentTable: 'block' })
            }
            i += count
          }
          return roots
        }
        if (command?.type === 'moveToSpace') {
          const space = this.tx.getRecord<SpaceRecord>('space', command.spaceId)
          if (!space?.alive) throw new Error('Destination workspace is missing or trashed')
          for (const blockId of roots) {
            this.moveBlock({ blockId, targetParentId: space.id, targetParentTable: 'space' })
          }
          return roots
        }
        if (command?.type === 'moveTo' || command?.type === 'copyTo') {
          const target = this.editableSelectionPage(command.pageId, new Set(roots))
          if (!roots.length) return []
          if (command.type === 'copyTo') {
            const { operations, copies } = planDuplicateBlocks(this, roots)
            const ids = roots.map(id => copies.get(id)!)
            for (const id of ids) operations.push({ table: 'block', id, path: ['parent_id'], command: 'set', args: target.id })
            operations.push({ table: 'block', id: target.id, path: ['content'], command: 'set', args: [...target.content, ...ids] })
            this.tx.commit({ operations })
            return ids
          }
          const tail = target.content.slice(target.content.length - roots.length)
          if (!isDeepStrictEqual(tail, roots)) {
            const parents = new Set(roots.map(id => read(id)!.parent_id))
            for (const blockId of roots) this.moveBlock({ blockId, targetParentId: target.id, targetParentTable: 'block' })
            for (const parentId of parents) this.cleanupEmptyColumn(parentId)
          }
          return roots
        }
        if (command?.type !== 'color' || (command.color !== undefined && typeof command.color !== 'string')) {
          throw new Error('Invalid selection command')
        }
        const operations: Operation[] = []
        for (const id of new Set(blockIds)) {
          if (read(id)!.format.block_color === command.color) continue
          operations.push({ table: 'block', id, path: ['format', 'block_color'],
            ...(command.color === undefined ? { command: 'delete' } : { command: 'set', args: command.color }) })
        }
        if (operations.length) this.tx.commit({ operations })
        return roots
      }
      if (!['duplicate', 'indent', 'outdent', 'moveUp', 'moveDown'].includes(command)) throw new Error('Unknown selection command')
      if (!roots.length) return []
      if (command === 'duplicate') {
        const { operations, copies } = planDuplicateBlocks(this, roots)
        for (const { parent, ids } of runs) {
          let after = ids.at(-1)!
          for (const original of ids) {
            const id = copies.get(original)!
            operations.push({ table: 'block', id: parent.id, path: ['content'], command: 'listAfter', args: { id, after } })
            after = id
          }
        }
        this.tx.commit({ operations })
        return roots.map(id => copies.get(id)!)
      }
      const moves = planSelectionMoves(read, pageId, runs, command, revealed)
      if (!moves.length) return roots
      for (const move of moves) this.moveBlock({ ...move, targetParentTable: 'block' })
      return selectedBlockRoots(read, read(pageId)!, roots, revealed)
    })
  }

  private dropBlockSelection(page: BlockRecord, roots: string[], command: Extract<BlockSelectionCommand, { type: 'drop' }>,
    revealed: ReadonlySet<string>): string[] {
    const { targetId, placement, copy } = command
    if (!['before', 'after', 'left', 'right', 'inside'].includes(placement) || typeof copy !== 'boolean') {
      throw new Error('Invalid block drop placement')
    }
    const read = (id: string) => this.getBlock(id)
    selectedBlockRoots(read, page, [targetId], revealed)
    const target = read(targetId)!
    if (placement === 'inside' && !isToggleBlock(target.type)) throw new Error('Expected a toggle drop target')
    const moving = new Set(roots)
    for (let node = target; node.id !== page.id; node = read(node.parent_id)!) {
      if (moving.has(node.id)) throw new Error('Cannot drop a selection into itself or its subtree')
    }
    if (!roots.length) return []

    let ids = roots
    if (copy) {
      const { operations, copies } = planDuplicateBlocks(this, roots)
      this.tx.commit({ operations })
      ids = roots.map(id => copies.get(id)!)
    }
    if (placement === 'left' || placement === 'right') {
      if (!this.wrapColumnGroup(target, ids.map(id => read(id)!), placement, 'user')) throw new Error('Invalid column drop target')
    } else {
      const oldParents = new Set(copy ? [] : roots.map(id => read(id)!.parent_id))
      let afterId = placement === 'after' ? target.id : undefined
      for (const blockId of ids) {
        this.moveBlock({ blockId, targetParentTable: 'block', targetParentId: placement === 'inside' ? target.id : target.parent_id,
          beforeId: placement === 'before' ? target.id : undefined, afterId, expandToggle: placement === 'inside' })
        if (placement === 'after') afterId = blockId
      }
      for (const parentId of oldParents) this.cleanupEmptyColumn(parentId)
    }
    return ids
  }

  private editableSelectionPage(pageId: string, moving?: Set<string>): BlockRecord {
    const page = this.getBlock(pageId)
    if (!page?.alive || !['page', 'collection_view_page'].includes(page.type) || page.format.page_locked) {
      throw new Error('Selection requires an editable page')
    }
    const seen = new Set<string>()
    let current = page
    while (current.alive && !seen.has(current.id)) {
      seen.add(current.id)
      if (moving?.has(current.id)) throw new Error('Cannot move a block into its subtree')
      if (current.parent_table === 'space') {
        const space = this.tx.getRecord<SpaceRecord>('space', current.parent_id)
        if (space?.alive && space.pages.includes(current.id)) return page
        break
      }
      if (current.parent_table === 'collection') {
        const collection = this.tx.getRecord<CollectionRecord>('collection', current.parent_id)
        const owner = collection?.alive && this.getBlock(collection.parent_id)
        if (!owner || owner.format.collection_id !== collection.id) break
        current = owner
      } else {
        const parent = this.getBlock(current.parent_id)
        if (!parent?.content.includes(current.id)) break
        current = parent
      }
    }
    throw new Error('Current page is no longer visible')
  }

  indentBlock(blockId: string, author: TransactionAuthor = 'user'): BlockRecord | undefined {
    const block = this.getBlock(blockId)
    if (!block || block.parent_table !== 'block') return undefined
    const parent = this.getBlock(block.parent_id)
    if (!parent) return undefined

    const idx = parent.content.indexOf(block.id)
    if (idx <= 0) return undefined

    const prevSiblingId = parent.content[idx - 1]
    const prevSibling = this.getBlock(prevSiblingId)
    if (!prevSibling || !prevSibling.alive) return undefined
    if (prevSibling.type === 'divider' || prevSibling.type === 'image') return undefined

    return this.moveBlock({
      blockId: block.id,
      targetParentId: prevSibling.id,
      targetParentTable: 'block',
      author
    })
  }

  outdentBlock(blockId: string, author: TransactionAuthor = 'user'): BlockRecord | undefined {
    const block = this.getBlock(blockId)
    if (!block || block.parent_table !== 'block') return undefined
    const parent = this.getBlock(block.parent_id)
    if (!parent || parent.parent_table !== 'block') return undefined
    if (parent.type === 'page' || parent.type === 'column' || parent.type === 'column_list') {
      return undefined
    }

    return this.moveBlock({
      blockId: block.id,
      targetParentId: parent.parent_id,
      targetParentTable: parent.parent_table,
      afterId: parent.id,
      author
    })
  }

  wrapBlocksInColumns(
    targetBlockId: string,
    draggedBlockId: string,
    side: 'left' | 'right',
    author: TransactionAuthor = 'user'
  ): void {
    this.tx.runCommand(author, 'Create multi-column layout', () => {
      if (targetBlockId === draggedBlockId) return
      const target = this.getBlock(targetBlockId)
      const dragged = this.getBlock(draggedBlockId)
      if (!target || !dragged || target.parent_table !== 'block') return
      this.wrapColumnGroup(target, [dragged], side, author)
    })
  }

  private wrapColumnGroup(target: BlockRecord, dragged: BlockRecord[], side: 'left' | 'right', author: TransactionAuthor): boolean {
    const now = Date.now()
    const ops: Operation[] = []

    for (const block of dragged) {
      if (block.parent_table !== 'space' && block.parent_table !== 'block') continue
      ops.push({
        table: block.parent_table,
        id: block.parent_id,
        path: block.parent_table === 'space' ? ['pages'] : ['content'],
        command: 'listRemove',
        args: { id: block.id }
      })
    }

    const targetParent = this.getBlock(target.parent_id)
    if (!targetParent?.alive) return false

    if (targetParent.type === 'column' && targetParent.parent_table === 'block') {
      // Target is already inside a column -> add a new column beside it in the same column_list
      const columnList = this.getBlock(targetParent.parent_id)
      if (!columnList?.alive || columnList.type !== 'column_list') return false

      const newColId = randomUUID()
      const colCount = columnList.content.length + 1
      const ratio = Number((1 / colCount).toFixed(4))

      const newCol: BlockRecord = {
        id: newColId,
        type: 'column',
        parent_id: columnList.id,
        parent_table: 'block',
        content: dragged.map(block => block.id),
        properties: {},
        format: { column_ratio: ratio },
        alive: true,
        version: 1,
        created_time: now,
        last_edited_time: now
      }

      ops.push({ table: 'block', id: newColId, path: [], command: 'set', args: newCol })
      for (const block of dragged) ops.push({
        table: 'block',
        id: block.id,
        path: [],
        command: 'update',
        args: { parent_id: newColId, parent_table: 'block' }
      })
      ops.push({
        table: 'block',
        id: columnList.id,
        path: ['content'],
        command: side === 'left' ? 'listBefore' : 'listAfter',
        args:
          side === 'left'
            ? { id: newColId, before: targetParent.id }
            : { id: newColId, after: targetParent.id }
      })
      for (const existingColId of columnList.content) {
        ops.push({
          table: 'block',
          id: existingColId,
          path: ['format'],
          command: 'update',
          args: { column_ratio: ratio }
        })
      }
    } else {
      // Wrap target and dragged into a brand-new column_list with 2 columns
      const colListId = randomUUID()
      const leftColId = randomUUID()
      const rightColId = randomUUID()
      const leftBlocks = side === 'left' ? dragged : [target]
      const rightBlocks = side === 'left' ? [target] : dragged

      const colList: BlockRecord = {
        id: colListId,
        type: 'column_list',
        parent_id: target.parent_id,
        parent_table: target.parent_table,
        content: [leftColId, rightColId],
        properties: {},
        format: {},
        alive: true,
        version: 1,
        created_time: now,
        last_edited_time: now
      }
      const leftCol: BlockRecord = {
        id: leftColId,
        type: 'column',
        parent_id: colListId,
        parent_table: 'block',
        content: leftBlocks.map(block => block.id),
        properties: {},
        format: { column_ratio: 0.5 },
        alive: true,
        version: 1,
        created_time: now,
        last_edited_time: now
      }
      const rightCol: BlockRecord = {
        id: rightColId,
        type: 'column',
        parent_id: colListId,
        parent_table: 'block',
        content: rightBlocks.map(block => block.id),
        properties: {},
        format: { column_ratio: 0.5 },
        alive: true,
        version: 1,
        created_time: now,
        last_edited_time: now
      }

      ops.push({ table: 'block', id: colListId, path: [], command: 'set', args: colList })
      ops.push({ table: 'block', id: leftColId, path: [], command: 'set', args: leftCol })
      ops.push({ table: 'block', id: rightColId, path: [], command: 'set', args: rightCol })
      ops.push({
        table: 'block',
        id: target.parent_id,
        path: ['content'],
        command: 'listBefore',
        args: { id: colListId, before: target.id }
      })
      ops.push({
        table: 'block',
        id: target.parent_id,
        path: ['content'],
        command: 'listRemove',
        args: { id: target.id }
      })
      for (const block of leftBlocks) ops.push({
        table: 'block',
        id: block.id,
        path: [],
        command: 'update',
        args: { parent_id: leftColId, parent_table: 'block' }
      })
      for (const block of rightBlocks) ops.push({
        table: 'block',
        id: block.id,
        path: [],
        command: 'update',
        args: { parent_id: rightColId, parent_table: 'block' }
      })
    }

    this.tx.commit({
      author,
      label: 'Create multi-column layout',
      operations: ops
    })

    const oldParents = new Set(dragged.filter(block => block.parent_table === 'block').map(block => block.parent_id))
    for (const id of oldParents) this.cleanupEmptyColumn(id, author)
    return true
  }

  cleanupEmptyColumn(columnId: string, author: TransactionAuthor = 'user'): void {
    const col = this.getBlock(columnId)
    if (!col?.alive || col.type !== 'column' || col.content.length > 0) return
    const colList = this.getBlock(col.parent_id)
    if (!colList?.alive || colList.type !== 'column_list') return

    const remainingColIds = colList.content.filter((id) => id !== col.id)
    const ops: Operation[] = [
      { table: 'block', id: col.id, path: ['alive'], command: 'set', args: false },
      {
        table: 'block',
        id: colList.id,
        path: ['content'],
        command: 'listRemove',
        args: { id: col.id }
      }
    ]

    if (remainingColIds.length === 1 && colList.parent_table === 'block') {
      // Unwrap single remaining column back into colList's parent
      const lastCol = this.getBlock(remainingColIds[0])
      if (lastCol) {
        let prevId = colList.id
        for (const childId of lastCol.content) {
          ops.push({
            table: 'block',
            id: childId,
            path: [],
            command: 'update',
            args: { parent_id: colList.parent_id, parent_table: colList.parent_table }
          })
          ops.push({
            table: 'block',
            id: colList.parent_id,
            path: ['content'],
            command: 'listAfter',
            args: { id: childId, after: prevId }
          })
          prevId = childId
        }
        ops.push({ table: 'block', id: lastCol.id, path: ['alive'], command: 'set', args: false })
      }
      ops.push({
        table: 'block',
        id: colList.parent_id,
        path: ['content'],
        command: 'listRemove',
        args: { id: colList.id }
      })
      ops.push({ table: 'block', id: colList.id, path: ['alive'], command: 'set', args: false })
    } else if (remainingColIds.length > 1) {
      const ratio = Number((1 / remainingColIds.length).toFixed(4))
      for (const cid of remainingColIds) {
        ops.push({
          table: 'block',
          id: cid,
          path: ['format'],
          command: 'update',
          args: { column_ratio: ratio }
        })
      }
    }

    this.tx.commit({
      author,
      label: 'Collapse empty column',
      operations: ops
    })
  }

  // The database nonce survives restarts. The canonical path distinguishes a copied database.
  private workspaceClipboardScope(): string {
    const key = 'synced-clipboard-workspace-id'
    let nonce = this.getKvState<string>(key)
    if (!nonce) {
      this.db.run('INSERT OR IGNORE INTO kv_state (key, value, updated_time) VALUES (?, ?, ?)',
        key, JSON.stringify(randomUUID()), Date.now())
      nonce = this.getKvState<string>(key)
    }
    return createHash('sha256').update(JSON.stringify([realpathSync(this.workspaceDir), nonce])).digest('hex')
  }

  getSyncedClipboardLink(blockId: string): string {
    const block = this.getBlock(blockId)
    if (!block?.alive) throw new Error('同步块已移除')
    const source = block.type === 'synced_reference' && block.format.synced_source_id
      ? this.getBlock(block.format.synced_source_id) : block
    if (!source?.alive || source.type !== 'synced_block') throw new Error('找不到原始同步块')
    return SYNCED_REFERENCE_PREFIX + this.workspaceClipboardScope() + '/' + encodeURIComponent(source.id)
  }

  pasteSyncedClipboardLink(link: string, pageId: string, afterId?: string): BlockRecord {
    const scope = this.workspaceClipboardScope() + '/'
    const prefix = SYNCED_REFERENCE_PREFIXES.map(scheme => scheme + scope).find(candidate => link.startsWith(candidate))
    if (!prefix) throw new Error('此同步块引用仅在原工作区有效')
    const sourceId = decodeURIComponent(link.slice(prefix.length))
    const source = this.getBlock(sourceId)
    if (!source?.alive || source.type !== 'synced_block') throw new Error('找不到原始同步块')
    const page = this.getBlock(pageId)
    if (!page?.alive || page.format.page_locked || !['page', 'collection_view_page'].includes(page.type)) {
      throw new Error('目标页面不可编辑')
    }
    let parentId = page.id
    if (afterId) {
      const anchor = this.getBlockSubtree(page.id)?.blocks[afterId]
      if (!anchor?.alive || anchor.id === page.id || anchor.parent_table !== 'block') {
        throw new Error('粘贴位置已改变')
      }
      parentId = anchor.parent_id
    }
    return this.createSyncedReference(source.id, parentId, afterId)
  }

  createSyncedReference(
    sourceSyncedBlockId: string,
    parentId: string,
    afterId?: string,
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    return this.createBlock({
      parentId,
      type: 'synced_reference',
      format: { synced_source_id: sourceSyncedBlockId },
      afterId,
      author
    })
  }

  listComments(blockId: string): CommentRecord[] {
    const rows = this.db.all<{
      id: string
      block_id: string
      parent_comment_id: string | null
      text: string
      resolved: number
      alive: number
      version: number
      created_time: number
      last_edited_time: number
    }>(
      'SELECT * FROM comments WHERE block_id = ? AND alive = 1 ORDER BY created_time ASC',
      blockId
    )
    return rows.map((row) => ({
      id: row.id,
      block_id: row.block_id,
      parent_comment_id: row.parent_comment_id ?? undefined,
      text: row.text,
      resolved: row.resolved === 1,
      alive: row.alive === 1,
      version: row.version,
      created_time: row.created_time,
      last_edited_time: row.last_edited_time
    }))
  }

  addComment(
    blockId: string,
    text: string,
    parentCommentId?: string,
    author: TransactionAuthor = 'user'
  ): CommentRecord {
    const id = randomUUID()
    const now = Date.now()
    const comment: CommentRecord = {
      id,
      block_id: blockId,
      parent_comment_id: parentCommentId,
      text,
      resolved: false,
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }
    this.tx.commit({
      author,
      label: 'Add comment',
      operations: [{ table: 'comment', id, path: [], command: 'set', args: comment }]
    })
    return this.tx.getRecord<CommentRecord>('comment', id)!
  }

  resolveComment(
    commentId: string,
    resolved: boolean,
    author: TransactionAuthor = 'user'
  ): CommentRecord {
    this.tx.commit({
      author,
      label: resolved ? 'Resolve comment' : 'Reopen comment',
      operations: [
        { table: 'comment', id: commentId, path: ['resolved'], command: 'set', args: resolved }
      ]
    })
    return this.tx.getRecord<CommentRecord>('comment', commentId)!
  }

  // ==================== Database 2.0 Engine ====================

  convertSimpleTableToDatabase(tableId: string): BlockRecord {
    return this.tx.runGrouped('user', 'Convert table to database', () => {
      const table = this.getBlock(tableId)
      if (!table?.alive || table.type !== 'table') throw new Error('Simple table unavailable')
      const rows = this.simpleTableRows(table)
      const { schema, header, records, viewProperties } = simpleTableData(table, rows)
      const { block, collection, view } = this.createDatabaseRecords({
        parentId: table.parent_id, parentTable: table.parent_table, inline: true, schema,
        name: richTextToPlainText(table.properties.title), icon: table.format.page_icon
      }, table)
      const operations: Operation[] = records.map(({ id, values }) => ({
        table: 'block', id, path: [], command: 'update',
        args: { type: 'page', parent_table: 'collection', parent_id: collection.id, properties: values }
      }))
      if (header) operations.push({ table: 'block', id: header.id, path: ['alive'], command: 'set', args: false })
      operations.push({
        table: 'collection_view', id: view.id, path: ['format'], command: 'update',
        args: { table_order: records.map(record => record.id), properties: viewProperties }
      })
      this.tx.commit({ author: 'user', operations })
      return block
    })
  }

  createDatabase(input: CreateDatabaseInput) {
    return this.createDatabaseRecords(input)
  }

  private createDatabaseRecords(input: CreateDatabaseInput, existingTable?: BlockRecord): {
    block: BlockRecord
    collection: CollectionRecord
    view: CollectionViewRecord
  } {
    const now = Date.now()
    const blockId = existingTable?.id ?? randomUUID()
    const collectionId = randomUUID()
    const viewId = randomUUID()
    const row1Id = randomUUID()
    const row2Id = randomUUID()

    const viewType: ViewType = input.initialViewType ?? 'table'
    const name = input.name?.trim() || (viewType === 'form' ? 'Untitled form' : 'Untitled Database')
    const blockType: BlockType = input.inline ? 'collection_view' : 'collection_view_page'

    const defaultSchema: Record<string, PropertySchema> = {
      title: { id: 'title', name: 'Name', type: 'title' },
      status: makeStatusProperty(),
      priority: {
        id: 'priority',
        name: 'Priority',
        type: 'select',
        options: [
          { id: 'p_high', value: 'High', color: 'red' },
          { id: 'p_med', value: 'Medium', color: 'yellow' },
          { id: 'p_low', value: 'Low', color: 'blue' }
        ]
      },
      tags: {
        id: 'tags',
        name: 'Tags',
        type: 'multi_select',
        options: [
          { id: 't_core', value: 'Core', color: 'purple' },
          { id: 't_ui', value: 'UI', color: 'pink' },
          { id: 't_idea', value: 'Idea', color: 'orange' }
        ]
      },
      due_date: { id: 'due_date', name: 'Due Date', type: 'date' },
      progress: { id: 'progress', name: 'Progress', type: 'number', number_format: 'bar' },
      done: { id: 'done', name: 'Done', type: 'checkbox' }
    }

    const withExamples = !input.schema && input.withExamples === true
    const baseSchema = input.schema ?? (withExamples ? defaultSchema : {
      title: defaultSchema.title,
      ...(viewType === 'board' ? { status: defaultSchema.status } : {})
    })

    const date = viewType === 'calendar' || viewType === 'timeline' ? datePropertyForView(baseSchema) : undefined
    const board = viewType === 'board' ? boardPropertyForView(baseSchema) : undefined
    const viewProperty = date ?? board
    const schema = viewProperty ? { ...baseSchema, [viewProperty.id]: viewProperty } : baseSchema
    const collection: CollectionRecord = {
      id: collectionId,
      parent_id: blockId,
      name,
      icon: input.icon,
      schema,
      template_pages: [],
      format: { next_unique_id: withExamples ? 3 : 1 },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const view: CollectionViewRecord = {
      id: viewId,
      collection_id: collectionId,
      name: viewType.charAt(0).toUpperCase() + viewType.slice(1),
      type: viewType,
      query: {
        group_by: board ? { property: board.id } : undefined,
        aggregations: withExamples ? { title: 'count_all' } : {}
      },
      format: {
        ...(date && { date_property: date.id }),
        ...(viewType === 'form' && { database_form: defaultDatabaseForm(schema) }),
        properties: !withExamples ? Object.values(schema).map(prop => ({
          property: prop.id, visible: true, width: prop.type === 'title' ? 240 : 150
        })) : [
          { property: 'title', visible: true, width: 240 },
          { property: 'status', visible: true, width: 140 },
          { property: 'priority', visible: true, width: 120 },
          { property: 'tags', visible: true, width: 160 },
          { property: 'due_date', visible: true, width: 135 },
          { property: 'progress', visible: true, width: 120 },
          { property: 'done', visible: true, width: 72 }
        ]
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const responses: CollectionViewRecord | undefined = viewType === 'form' ? {
      ...view, id: randomUUID(), name: 'Responses', type: 'table',
      query: { aggregations: { title: 'count_all' } },
      format: { properties: view.format.properties }
    } : undefined
    const block: BlockRecord = {
      id: blockId,
      type: blockType,
      parent_id: input.parentId,
      parent_table: input.parentTable,
      content: [],
      properties: {
        ...existingTable?.properties,
        title: existingTable?.properties.title?.length ? existingTable.properties.title : plainTextToRichText(name)
      },
      format: {
        ...Object.fromEntries(Object.entries(existingTable?.format ?? {}).filter(([key]) => !key.startsWith('table_block_'))),
        page_icon: input.icon,
        collection_id: collectionId,
        view_ids: responses ? [viewId, responses.id] : [viewId]
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const today = new Date().toISOString().slice(0, 10)
    const row1: BlockRecord = {
      id: row1Id,
      type: 'page',
      parent_id: collectionId,
      parent_table: 'collection',
      content: [],
      properties: {
        title: plainTextToRichText('设计本地数据库视图'),
        status: 'In progress',
        priority: 'High',
        tags: ['Core', 'UI'],
        due_date: { start: today },
        progress: 70,
        done: false
      },
      format: { page_icon: '✨' },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const row2: BlockRecord = {
      id: row2Id,
      type: 'page',
      parent_id: collectionId,
      parent_table: 'collection',
      content: [],
      properties: {
        title: plainTextToRichText('支持 Side Peek 侧滑打开行页面'),
        status: 'Not started',
        priority: 'Medium',
        tags: ['UI'],
        due_date: { start: today },
        progress: 25,
        done: false
      },
      format: { page_icon: '📌' },
      alive: true,
      version: 1,
      created_time: now + 1,
      last_edited_time: now + 1
    }

    const parentListPath = input.parentTable === 'space' ? ['pages'] : ['content']
    this.tx.commit({
      author: input.author ?? 'user',
      label: `Create database "${name}"`,
      operations: [
        { table: 'collection', id: collectionId, path: [], command: 'set', args: collection },
        { table: 'collection_view', id: viewId, path: [], command: 'set', args: view },
        ...(responses ? [{ table: 'collection_view', id: responses.id, path: [], command: 'set', args: responses } satisfies Operation] : []),
        { table: 'block', id: blockId, path: [], command: 'set', args: block },
        ...(!withExamples ? [] : [row1, row2].map((row): Operation => ({
          table: 'block', id: row.id, path: [], command: 'set', args: row
        }))),
        ...(existingTable ? [] : [{
          table: input.parentTable === 'space' ? 'space' : 'block',
          id: input.parentId,
          path: parentListPath,
          command: input.beforeId ? 'listBefore' : 'listAfter',
          args: input.beforeId ? { id: blockId, before: input.beforeId } : { id: blockId, after: input.afterId }
        } satisfies Operation])
      ]
    })

    return {
      block: this.getBlock(blockId)!,
      collection: this.tx.getRecord<CollectionRecord>('collection', collectionId)!,
      view: this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    }
  }

  createLinkedDatabaseView(
    collectionId: string,
    parentId: string,
    afterId?: string,
    author: TransactionAuthor = 'user'
  ): { block: BlockRecord; view: CollectionViewRecord } {
    return this.insertLinkedDatabaseView({ collectionId, parentId, afterId }, author)
  }

  private linkedDatabasePath(start: BlockRecord | undefined, writable = false): string[] | undefined {
    const path: string[] = []
    const visited = new Set<string>()
    let block = start
    while (block?.alive && (!writable || !block.format.page_locked) && !visited.has(block.id)) {
      visited.add(block.id)
      if (['page', 'collection_view_page', 'collection_view'].includes(block.type)) {
        path.unshift(richTextToPlainText(block.properties.title) || 'Untitled')
      }
      if (block.parent_table === 'space') {
        const space = this.tx.getRecord<SpaceRecord>('space', block.parent_id)
        return space?.alive && space.pages.includes(block.id) ? [space.name, ...path] : undefined
      }
      if (block.parent_table === 'collection') {
        const collection = this.tx.getRecord<CollectionRecord>('collection', block.parent_id)
        if (!collection?.alive) return undefined
        block = this.getBlock(collection.parent_id)
        if (block?.format.collection_id !== collection.id || block.format.is_linked_view) return undefined
      } else {
        const parent = this.getBlock(block.parent_id)
        if (!parent?.content.includes(block.id)) return undefined
        block = parent
      }
    }
    return undefined
  }

  private linkedDatabaseOwner(collection: Pick<CollectionRecord, 'id' | 'parent_id'>, writable = false) {
    const owner = this.getBlock(collection.parent_id)
    if (!owner || !['collection_view', 'collection_view_page'].includes(owner.type) ||
        owner.format.collection_id !== collection.id || owner.format.is_linked_view) return undefined
    const path = this.linkedDatabasePath(owner, writable)
    return path && { owner, path }
  }

  listLinkedDatabaseSources(): LinkedDatabaseSource[] {
    const collections = this.db.all<Pick<CollectionRecord, 'id' | 'parent_id' | 'name' | 'icon'>>(
      'SELECT id, parent_id, name, icon FROM collections WHERE alive = 1 ORDER BY last_edited_time DESC'
    )
    return collections.flatMap(collection => {
      const source = this.linkedDatabaseOwner(collection)
      if (!source) return []
      const views = this.db.all<LinkedDatabaseSource['views'][number]>(
        `SELECT v.id, v.name, v.type FROM json_each(?) AS ids
         JOIN collection_views AS v ON v.id = ids.value
         WHERE v.alive = 1 AND v.collection_id = ? ORDER BY ids.key`,
        JSON.stringify(source.owner.format.view_ids ?? []), collection.id
      )
      return [{ collectionId: collection.id, blockId: source.owner.id, name: collection.name,
        icon: collection.icon ?? undefined, path: source.path.slice(0, -1), views }]
    })
  }

  searchPageCreationLocations(query: string): PageCreationLocation[] {
    const limit = 20
    const terms = searchTerms(query).map(term => term.text.normalize('NFKC').toLowerCase())
    const matches = (title: string) => {
      const normalized = title.normalize('NFKC').toLowerCase()
      return terms.every(term => normalized.includes(term))
    }
    return this.db.runInTransaction(() => {
      const spaces: PageCreationLocation[] = this.getSpaces().filter(space => matches(space.name)).map(space => ({
        type: 'space', id: space.id, title: space.name, icon: space.icon, path: []
      }))
      const pages: PageCreationLocation[] = []
      for (const hit of this.search(query, limit * 3, { titleOnly: true })) {
        if (hit.blockType !== 'page') continue
        const page = this.getBlock(hit.pageId)
        const path = page && this.pageCreationPath(page)
        if (!path) continue
        pages.push({ type: 'page', id: hit.pageId, title: hit.pageTitle, icon: hit.pageIcon, path: path.slice(0, -1) })
        if (pages.length === limit) break
      }
      const databases: PageCreationLocation[] = []
      const all = this.db.prepare('SELECT id, parent_id, name, icon FROM collections WHERE alive = 1 ORDER BY last_edited_time DESC')
      for (const row of all.iterate()) {
        const name = String(row.name)
        if (!matches(name)) continue
        const id = String(row.id)
        const source = this.linkedDatabaseOwner({ id, parent_id: String(row.parent_id) }, true)
        if (!source) continue
        databases.push({ type: 'database', id, title: name, icon: typeof row.icon === 'string' ? row.icon : undefined, path: source.path.slice(0, -1) })
        if (databases.length === limit) break
      }
      return [...spaces, ...pages, ...databases]
    }, 'read')
  }

  private pageCreationPath(page: BlockRecord): string[] | undefined {
    if (page.type !== 'page') return
    if (page.parent_table === 'collection' && this.tx.getRecord<CollectionRecord>('collection', page.parent_id)?.template_pages.includes(page.id)) return
    return this.linkedDatabasePath(page, true)
  }

  private databaseViewReference(viewBlockId: string, viewId: string) {
    const block = this.getBlock(viewBlockId)
    const collectionId = block?.format.collection_id
    if (!block || !collectionId || !['collection_view', 'collection_view_page'].includes(block.type) ||
        !block.format.view_ids?.includes(viewId) || !this.linkedDatabasePath(block)) throw new Error('Source view unavailable')
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
    if (!collection?.alive || !this.linkedDatabaseOwner(collection) ||
        (!block.format.is_linked_view && collection.parent_id !== block.id) ||
        !view?.alive || view.collection_id !== collectionId) throw new Error('Source view unavailable')
    return { collection, view }
  }

  getDatabaseViewClipboardLink(viewBlockId: string, viewId: string): string {
    this.databaseViewReference(viewBlockId, viewId)
    if (![viewBlockId, viewId].every(id => /^[A-Za-z0-9_-]+$/.test(id))) throw new Error('Invalid reference ID')
    return DATABASE_VIEW_REFERENCE_PREFIX + [this.workspaceClipboardScope(), viewBlockId, viewId].join('/')
  }

  pasteDatabaseViewClipboardLink(link: string, pageId: string, placement: DatabaseViewPastePlacement = {}): BlockRecord {
    const scope = this.workspaceClipboardScope() + '/'
    const prefix = DATABASE_VIEW_REFERENCE_PREFIXES.map(scheme => scheme + scope).find(candidate => link.startsWith(candidate))
    if (!prefix) throw new Error('Reference belongs to another workspace')
    const tokens = link.slice(prefix.length).split('/')
    if (tokens.length !== 2 || tokens.some(id => !id || /[^A-Za-z0-9_-]/.test(id))) throw new Error('Invalid view reference')
    const { collection, view } = this.databaseViewReference(tokens[0], tokens[1])
    const page = this.getBlock(pageId)
    if (!page || !['page', 'collection_view_page'].includes(page.type) || !this.linkedDatabasePath(page, true)) {
      throw new Error('Target page unavailable')
    }
    const { afterId, replaceBlockId } = placement
    const anchorId = afterId ?? replaceBlockId
    let parentId = pageId
    if (anchorId !== undefined) {
      const anchor = this.getBlock(anchorId)
      if (!anchor || anchor.parent_table !== 'block') throw new Error('Placement unavailable')
      parentId = anchor.parent_id
      // Validate the live parent chain before walking it to the nearest page boundary.
      let parent = this.getBlock(parentId)
      if (!this.linkedDatabasePath(parent, true)) throw new Error('Placement unavailable')
      while (parent && !['page', 'collection_view_page'].includes(parent.type) && parent.parent_table === 'block') {
        parent = this.getBlock(parent.parent_id)
      }
      if (parent?.id !== pageId) throw new Error('Placement outside target page')
    }
    return this.insertResolvedLinkedDatabaseView({ parentId, afterId, replaceBlockId, collectionId: collection.id },
      collection, view, 'user').block
  }

  insertLinkedDatabaseView(input: InsertLinkedDatabaseInput, author: TransactionAuthor = 'user') {
    const { collectionId, sourceViewId } = input
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    if (!collection?.alive) throw new Error('Collection unavailable')
    const source = this.linkedDatabaseOwner(collection)
    if (!source) throw new Error('Collection owner unavailable')
    const original = sourceViewId === undefined ? undefined :
      this.tx.getRecord<CollectionViewRecord>('collection_view', sourceViewId)
    if (sourceViewId !== undefined && (!original?.alive || original.collection_id !== collectionId ||
        !source.owner.format.view_ids?.includes(sourceViewId))) throw new Error('Source view unavailable')

    return this.insertResolvedLinkedDatabaseView(input, collection, original, author)
  }

  private insertResolvedLinkedDatabaseView(input: InsertLinkedDatabaseInput, collection: CollectionRecord,
    original: CollectionViewRecord | undefined, author: TransactionAuthor) {
    const { collectionId, parentId, beforeId, afterId, replaceBlockId } = input
    const parent = this.getBlock(parentId)
    if (!parent || !this.linkedDatabasePath(parent, true)) throw new Error('Parent unavailable')
    const anchors = [beforeId, afterId, replaceBlockId].filter(id => id !== undefined)
    if (anchors.length > 1) throw new Error('Conflicting linked database placement')
    const anchor = anchors.length ? this.getBlock(anchors[0]!) : undefined
    if (anchors.length && (!anchor?.alive || anchor.format.page_locked || anchor.parent_table !== 'block' ||
        anchor.parent_id !== parentId || !parent.content.includes(anchor.id))) throw new Error('Placement unavailable')
    if (replaceBlockId !== undefined && (anchor?.type !== 'text' || anchor.content.length ||
        richTextToPlainText(anchor.properties.title))) {
      throw new Error('Only empty text blocks can be replaced')
    }

    const now = Date.now()
    const blockId = replaceBlockId ?? randomUUID()
    const viewId = randomUUID()
    const copiedFormat = original && structuredClone(original.format)
    if (copiedFormat) delete copiedFormat.sidebar_pin

    const view: CollectionViewRecord = {
      id: viewId,
      collection_id: collectionId,
      name: original?.name ?? 'Table',
      type: original?.type ?? 'table',
      query: original ? structuredClone(original.query) : { aggregations: { title: 'count_all' } },
      format: copiedFormat ?? {
        properties: Object.keys(collection.schema).map((propId) => ({
          property: propId,
          visible: true,
          width: propId === 'title' ? 240 : 140
        }))
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const block: BlockRecord = {
      id: blockId,
      type: 'collection_view',
      parent_id: parentId,
      parent_table: 'block',
      content: [],
      properties: { title: plainTextToRichText(collection.name) },
      format: {
        collection_id: collectionId,
        view_ids: [viewId],
        is_linked_view: true
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    this.tx.commit({
      author,
      label: `Insert linked view of "${collection.name}"`,
      operations: [
        { table: 'collection_view', id: viewId, path: [], command: 'set', args: view },
        { table: 'block', id: blockId, path: [], command: 'set', args: block },
        ...(replaceBlockId !== undefined ? [] : [{
          table: 'block',
          id: parentId,
          path: ['content'],
          command: beforeId ? 'listBefore' : 'listAfter',
          args: beforeId ? { id: blockId, before: beforeId } : { id: blockId, after: afterId }
        } satisfies Operation])
      ]
    })

    return {
      block: this.getBlock(blockId)!,
      view: this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    }
  }

  listCollections(): CollectionRecord[] {
    const rows = this.db.all<{ id: string }>(
      'SELECT id FROM collections WHERE alive = 1 ORDER BY last_edited_time DESC'
    )
    return rows
      .map((r) => this.tx.getRecord<CollectionRecord>('collection', r.id))
      .filter((c): c is CollectionRecord => Boolean(c))
  }

  private relatedCollectionSchemas(root: CollectionRecord): Record<string, CollectionRecord> {
    const seen = new Set([root.id])
    const loaded: Record<string, CollectionRecord> = Object.create(null)
    loaded[root.id] = root
    const pending = [root]
    for (const collection of pending) {
      for (const relation of collectionRelations(collection)) {
        const id = relation.relation!.collection_id
        if (seen.has(id)) continue
        seen.add(id)
        const target = this.tx.getRecord<CollectionRecord>('collection', id)
        if (!target?.alive) continue
        loaded[id] = target
        pending.push(target)
      }
    }
    return loaded
  }

  getDatabaseBundle(collectionId: string, viewIds?: string[], viewBlockId?: string): DatabaseBundle | undefined {
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    if (!collection?.alive) return undefined
    if (viewBlockId !== undefined) {
      const block = this.getBlock(viewBlockId)
      if (!block?.alive || (block.type !== 'collection_view' && block.type !== 'collection_view_page') ||
          block.format.collection_id !== collectionId) return undefined
      if (block.format.is_linked_view && !this.linkedDatabaseOwner(collection)) return undefined
      viewIds = block.format.view_ids
    }

    let views: CollectionViewRecord[]
    if (viewIds && viewIds.length > 0) {
      views = viewIds
        .map((id) => this.tx.getRecord<CollectionViewRecord>('collection_view', id))
        .filter((v): v is CollectionViewRecord => Boolean(v?.alive && v.collection_id === collectionId))
    } else {
      const viewRows = this.db.all<{ id: string }>(
        'SELECT id FROM collection_views WHERE collection_id = ? AND alive = 1 ORDER BY created_time ASC',
        collectionId
      )
      views = viewRows
        .map((r) => this.tx.getRecord<CollectionViewRecord>('collection_view', r.id))
        .filter((v): v is CollectionViewRecord => Boolean(v))
    }

    const rows = this.tx.getCollectionRows(collectionId)
    const templates = [...new Set(collection.template_pages)].flatMap(id => this.getLiveDatabaseTemplate(collection, id) ?? [])

    const relatedRowsById: Record<string, BlockRecord> = Object.create(null)
    const relatedCollectionsById = this.relatedCollectionSchemas(collection)
    // The relation picker needs all records in directly related databases.
    for (const id of new Set(collectionRelations(collection).map(prop => prop.relation!.collection_id))) {
      if (!relatedCollectionsById[id]) continue
      for (const row of id === collectionId ? rows : this.tx.getCollectionRows(id)) relatedRowsById[row.id] = row
    }

    // Formulas can follow chains of relation links. Walk the records that
    // are actually linked, without loading all rows from indirect databases.
    const fields = new Map(Object.values(relatedCollectionsById).map(source => [source.id, collectionRelations(source)]))
    const pending = [...rows, ...templates]
    const visited = new Set(pending.map(row => row.id))
    const roots = new Map(rows.map(row => [row.id, row]))
    for (const row of pending) {
      for (const relation of fields.get(row.parent_id) ?? []) {
        const target = relatedCollectionsById[relation.relation!.collection_id]
        const ids = row.properties[relation.id]
        if (!target || !Array.isArray(ids)) continue
        for (const id of ids) {
          if (typeof id !== 'string') continue
          const linked = roots.get(id) ?? relatedRowsById[id] ?? this.getBlock(id)
          if (!linked?.alive || linked.parent_table !== 'collection' || linked.parent_id !== target.id || target.template_pages.includes(id)) continue
          relatedRowsById[id] = linked
          if (visited.has(id)) continue
          visited.add(id)
          pending.push(linked)
        }
      }
    }

    const files = Object.values(collection.schema).filter(property => property.type === 'files')
    const assetIds = new Set<string>()
    for (const field of files) {
      for (const row of [...rows, ...templates]) {
        for (const source of readDatabaseAttachments(row.properties[field.id])) {
          const id = localAttachmentId(source)
          if (id) assetIds.add(id)
        }
      }
    }
    const attachmentsBySource = assetIds.size ? Object.fromEntries(
      this.db.all<{ id: string; filename: string; mime_type: string }>(
        'SELECT id, filename, mime_type FROM assets WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify([...assetIds])
      ).map(({ id, filename, mime_type }): [string, DatabaseAttachmentInfo] =>
        [AssetStore.getProtocolUrl(id), { name: filename, mimeType: mime_type }])
    ) : undefined
    return { collection, views, rows, templates, relatedRowsById, relatedCollectionsById, attachmentsBySource }
  }

  getGalleryContentPreviews(viewId: string, rowIds: readonly string[]): Record<string, GalleryContentPreview> {
    const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
    const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
    if (!view?.alive || !collection?.alive || view.type !== 'gallery' ||
        getGalleryPreviewSource(view.format.cover_source) !== 'page_content' || !Array.isArray(rowIds) || !rowIds.length) return {}
    const templates = new Set(collection.template_pages)
    const ids = [...new Set(rowIds)].filter(id => typeof id === 'string' && !templates.has(id))
    const children = this.db.all<{ rowId: string; type: string; properties: string; displaySource: unknown }>(
      `SELECT page.id AS rowId, child.type, child.properties,
              json_extract(child.format, '$.display_source') AS displaySource
       FROM json_each(?) AS ids
       JOIN blocks AS page ON page.id = ids.value
       JOIN blocks AS child ON child.id = (
         SELECT block.id FROM json_each(page.content) AS item
         JOIN blocks AS block ON block.id = item.value
         WHERE block.alive = 1 AND block.parent_table = 'block' AND block.parent_id = page.id
         ORDER BY item.key LIMIT 1
       )
       WHERE page.alive = 1 AND page.type = 'page' AND page.parent_table = 'collection' AND page.parent_id = ?`,
      JSON.stringify(ids), collection.id
    )
    const previews: Array<[string, GalleryContentPreview]> = []
    for (const child of children) {
      const properties: BlockProperties = JSON.parse(child.properties)
      const source = typeof child.displaySource === 'string' && child.displaySource || richTextToPlainText(properties.source)
      if ((child.type === 'image' || child.type === 'video') && (/^(https?:\/\/|data:image\/)/i.test(source) || isWorkspaceAssetUrl(source))) {
        previews.push([child.rowId, { kind: child.type, source }])
      } else {
        const text = richTextToPlainText(properties.title).trim()
        if (text) previews.push([child.rowId, { kind: 'text', text: text.length > 360 ? text.slice(0, 359) + '…' : text }])
      }
    }
    return Object.fromEntries(previews)
  }

  private databaseTitleOperations(collectionId: string, title: RichText, sourceBlockId?: string): Operation[] {
    // Include trashed links so restoring one also restores the current name.
    const blocks = this.db.all<{ id: string }>(
      `SELECT id FROM blocks WHERE type IN ('collection_view', 'collection_view_page')
       AND (json_extract(format, '$.collection_id') = ?
            OR id = (SELECT parent_id FROM collections WHERE id = ?))`, collectionId, collectionId
    )
    return blocks.filter(block => block.id !== sourceBlockId).map(block => ({
      table: 'block', id: block.id, path: ['properties', 'title'], command: 'set', args: title
    }))
  }

  updateCollection(
    collectionId: string,
    patch: Partial<Pick<CollectionRecord, 'name' | 'description' | 'icon' | 'schema'>>,
    author: TransactionAuthor = 'user'
  ): CollectionRecord {
    this.tx.commit({
      author,
      label: 'Update database metadata',
      operations: [
        { table: 'collection', id: collectionId, path: [], command: 'update', args: patch },
        ...(patch.name === undefined ? [] : this.databaseTitleOperations(collectionId, plainTextToRichText(patch.name)))
      ]
    })
    return this.tx.getRecord<CollectionRecord>('collection', collectionId)!
  }

  private getLiveDatabaseTemplate(collection: CollectionRecord, templateId: unknown): BlockRecord | undefined {
    if (typeof templateId !== 'string' || !collection.template_pages.includes(templateId)) return
    const template = this.getBlock(templateId)
    if (template?.alive && template.type === 'page' &&
        template.parent_table === 'collection' && template.parent_id === collection.id) return template
  }

  setDatabaseDefaultTemplate(collectionId: string, viewId: string | null, templateId?: string | null): void {
    this.tx.runCommand('user', 'Change default database template', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      const view = viewId === null ? undefined : this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (viewId !== null && (!view?.alive || view.collection_id !== collectionId)) throw new Error('Database view unavailable')
      if (templateId != null && !this.getLiveDatabaseTemplate(collection, templateId)) {
        throw new Error('Template unavailable in this database')
      }
      const value = viewId === null && templateId === null ? undefined : templateId
      const current = (view?.format ?? collection.format).default_template_id
      if (current === value) return
      this.tx.commit({ author: 'user', operations: [{
        table: view ? 'collection_view' : 'collection', id: view?.id ?? collectionId,
        path: ['format', 'default_template_id'],
        ...(value === undefined ? { command: 'delete' } : { command: 'set', args: value })
      }] })
    })
  }

  createDatabaseRowForView(viewId: string, options: DatabaseRowCreationOptions = {}): BlockRecord {
    return this.tx.runCommand('user', 'Create database record', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || !collection?.alive) throw new Error('Database view unavailable')
      const scoped = view.format.default_template_id
      const selected = options.templateId !== undefined ? options.templateId : scoped === null ? null :
        this.getLiveDatabaseTemplate(collection, scoped)?.id ??
        this.getLiveDatabaseTemplate(collection, collection.format.default_template_id)?.id
      const config = getDatabaseSubItems(collection)
      if (options.parentRowId !== undefined && !config?.enabled) throw new Error('Enable sub-items before creating a child task')
      const fallbackProperties: BlockProperties = { ...options.fallbackProperties }
      const inferToday = (filter?: FilterGroup) => {
        if (filter?.operator !== 'and') return
        for (const rule of filter.filters) {
          if ('filters' in rule) inferToday(rule)
          else if (rule.operator === 'date_relative' && rule.value === 'today' &&
                   Object.hasOwn(collection.schema, rule.property) && collection.schema[rule.property].type === 'date' &&
                   !Object.hasOwn(fallbackProperties, rule.property)) {
            fallbackProperties[rule.property] = { start: localToday() }
          }
        }
      }
      inferToday(view.query.filter)
      const row = selected != null
        ? this.createDatabaseRowFromTemplate(collection.id, selected, { ...options, fallbackProperties })
        : this.createDatabaseRow(collection.id, { ...fallbackProperties, ...options.initialProperties })
      if (options.parentRowId === undefined || !config) return row
      const child = this.updateDatabaseRowProperty(row.id, config.parent_property, [options.parentRowId])
      if (subItemViewKind(view.type) === 'nested' && view.format.sub_items_collapsed?.includes(options.parentRowId)) {
        this.updateDatabaseSubItemView(view.id, { kind: 'collapse', rowId: options.parentRowId, collapsed: false })
      }
      return child
    })
  }

  createDatabaseTemplate(collectionId: string): BlockRecord {
    return this.tx.runCommand('user', 'Create database template', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      const id = randomUUID()
      const now = Date.now()
      const template: BlockRecord = {
        id, type: 'page', parent_table: 'collection', parent_id: collectionId, alive: true,
        content: [], properties: { title: plainTextToRichText('New template') }, format: {},
        version: 1, created_time: now, last_edited_time: now
      }
      this.tx.commit({
        author: 'user',
        operations: [
          { table: 'block', id, path: [], command: 'set', args: template },
          { table: 'collection', id: collectionId, path: ['template_pages'], command: 'listAfter', args: { id } }
        ]
      })
      return this.getBlock(id)!
    })
  }

  duplicateDatabaseTemplate(collectionId: string, templateId: string): BlockRecord {
    return this.tx.runCommand('user', 'Duplicate database template', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive || !this.getLiveDatabaseTemplate(collection, templateId)) {
        throw new Error('Template unavailable in this database')
      }
      return this.duplicateBlock(templateId)
    })
  }

  trashDatabaseTemplate(collectionId: string, templateId: string): void {
    this.tx.runCommand('user', 'Delete database template', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive || !this.getLiveDatabaseTemplate(collection, templateId)) {
        throw new Error('Template unavailable in this database')
      }
      this.trashBlock(templateId)
    })
  }

  setDatabaseTemplateRepeat(collectionId: string, templateId: string, repeat: DatabaseTemplateRepeat | null): void {
    const schedule = readTemplateRepeat(repeat)
    if (repeat !== null && !schedule) throw new Error('Invalid repeat schedule')
    this.tx.runCommand('user', 'Change database template repeat', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      const template = collection?.alive && this.getLiveDatabaseTemplate(collection, templateId)
      if (!collection || !template || !this.tx.visibleOwningPageId(template)) throw new Error('Template unavailable in this database')
      if (schedule?.dateProperty && collection.schema[schedule.dateProperty]?.type !== 'date') throw new Error('Date property unavailable')
      if (isDeepStrictEqual(schedule, template.format.database_template_repeat)) return
      this.tx.commit({ author: 'user', operations: [{
        table: 'block', id: templateId, path: ['format', 'database_template_repeat'],
        ...(schedule ? { command: 'set', args: schedule } : { command: 'delete' })
      }] })
    })
  }

  runDueDatabaseTemplates(now = new Date()): { created: number; failures: Array<{ id: string; message: string }> } {
    if (!Number.isFinite(now.getTime())) throw new Error('Invalid clock value')
    let created = 0
    const failures: Array<{ id: string; message: string }> = []
    const candidates = this.db.all<{ id: string; parent_id: string; schedule: string; last_day: string | null }>(`
      SELECT b.id, b.parent_id, json_extract(b.format, '$.database_template_repeat') AS schedule, r.last_day
      FROM blocks b LEFT JOIN database_template_runs r ON r.template_id = b.id
      WHERE b.alive = 1 AND b.type = 'page' AND b.parent_table = 'collection'
        AND json_type(b.format, '$.database_template_repeat') = 'object' ORDER BY r.last_day, b.id`)
    for (const { id, parent_id: collectionId, schedule: json, last_day: last } of candidates) {
      const batchSize = Math.min(12, 24 - created)
      if (batchSize === 0) break
      try {
        const schedule = readTemplateRepeat(JSON.parse(json))
        if (!schedule || nextTemplateDay(schedule, last ?? undefined) > lastDueTemplateDay(schedule, now)) continue
        created += this.tx.runCommand('system', 'Run repeating database template', () => {
          const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
          const template = collection?.alive && this.getLiveDatabaseTemplate(collection, id)
          const repeat = template && readTemplateRepeat(template.format.database_template_repeat)
          if (!template || !repeat || !this.tx.visibleOwningPageId(template)) return 0
          const until = lastDueTemplateDay(repeat, now)
          const cursor = this.db.get<{ last_day: string }>('SELECT last_day FROM database_template_runs WHERE template_id = ?', id)
          let day = nextTemplateDay(repeat, cursor?.last_day)
          let count = 0
          // Bound catch-up work to keep a long offline period from blocking the desktop.
          while (count < batchSize && day <= until) {
            this.materializeDatabaseTemplate(collectionId, id, {}, undefined, day)
            this.db.run('INSERT OR REPLACE INTO database_template_runs (template_id, last_day) VALUES (?, ?)', id, day)
            count++
            day = nextTemplateDay(repeat, day)
          }
          return count
        })
      } catch (error) {
        failures.push({ id, message: error instanceof Error ? error.message : String(error) })
      }
    }
    return { created, failures }
  }

  createDatabaseRowFromTemplate(
    collectionId: string, templateId: string, options: Omit<DatabaseRowCreationOptions, 'templateId'> = {}
  ): BlockRecord {
    return this.tx.runCommand('user', 'New record from template', () =>
      this.materializeDatabaseTemplate(collectionId, templateId, options))
  }

  applyDatabaseTemplateToRow(rowId: string, templateId: string): BlockRecord {
    return this.tx.runCommand('user', 'Apply database template', () => {
      const row = this.getBlock(rowId)
      const collection = row?.parent_table === 'collection'
        ? this.tx.getRecord<CollectionRecord>('collection', row.parent_id) : undefined
      if (!row?.alive || row.type !== 'page' || !collection?.alive || collection.template_pages.includes(row.id)) {
        throw new Error('Database record unavailable')
      }
      if (!canApplyTemplateToRecord(row, id => this.getBlock(id))) {
        throw new Error('This record already has content or is locked')
      }
      return this.materializeDatabaseTemplate(collection.id, templateId, {}, row)
    })
  }

  private materializeDatabaseTemplate(
    collectionId: string, templateId: string, options: Omit<DatabaseRowCreationOptions, 'templateId'>,
    row?: BlockRecord, scheduledDay?: string
  ): BlockRecord {
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    const template = collection?.alive && this.getLiveDatabaseTemplate(collection, templateId)
    if (!collection || !template) {
      throw new Error('Template unavailable in this database')
    }
    const plan = planDuplicateBlocks(this, [templateId], row && new Map([[templateId, row.id]]))
    const id = plan.copies.get(templateId)!
    const root = plan.operations.find(operation => operation.table === 'block' && operation.id === id)!
    const copy = root.args as BlockRecord
    const defaults = { ...options.fallbackProperties, ...copy.properties, ...options.initialProperties }
    const repeatDate = template.format.database_template_repeat?.dateProperty
    if (scheduledDay && repeatDate && collection.schema[repeatDate]?.type === 'date') defaults[repeatDate] = { start: scheduledDay }
    if ((scheduledDay || copy.format.database_template_title_date === 'today') && richTextToPlainText(copy.properties.title) === '@Today') {
      const configured = copy.format.database_template_date_property
      const dateProperty = configured && Object.hasOwn(collection.schema, configured) && collection.schema[configured].type === 'date'
        ? configured : undefined
      const date = dateProperty ? readFormulaDate(row?.properties[dateProperty] ?? defaults[dateProperty]) : undefined
      const start = date?.start.slice(0, 10)
      const day = scheduledDay ?? (start && isCalendarDay(start) ? start : localToday())
      if (dateProperty && defaults[dateProperty] === undefined) defaults[dateProperty] = { start: day }
      if (options.initialProperties?.title === undefined) {
        const label = new Date(day + 'T00:00:00Z').toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' })
        defaults.title = [[label, [['d', { type: 'date', start_date: day, date_format: 'relative' }]]]]
      }
    }
    const properties: BlockProperties = {}
    if (!row || !richTextToPlainText(row.properties.title)) properties.title = defaults.title ?? []
    const links: Array<{ property: string; value: string[] }> = []
    for (const property of Object.values(collection.schema)) {
      const value = defaults[property.id]
      if (property.relation?.sub_item_role || property.relation?.dependency_role || value === undefined || (row && Object.hasOwn(row.properties, property.id)) ||
          ['title', 'formula', 'rollup', 'unique_id', 'button', 'created_time', 'last_edited_time'].includes(property.type)) continue
      if (property.type === 'relation') {
        if (Array.isArray(value) && value.length) links.push({ property: property.id, value })
      } else {
        properties[property.id] = value
      }
    }

    const operations = plan.operations.filter(operation => operation !== root)
    const author = scheduledDay ? 'system' : 'user'
    if (!row) this.insertDatabaseRow(collectionId, id, properties, '', author)
    else if (Object.keys(properties).length) {
      operations.push({ table: 'block', id, path: ['properties'], command: 'update', args: properties })
    }
    const { page_locked: _lock, database_template_title_date: _dateTitle, database_template_date_property: _dateProperty, ...format } = copy.format
    operations.push({
      table: 'block', id, path: [], command: 'update', args: {
        content: [...copy.content, ...(row?.content ?? [])],
        format: { ...format, ...row?.format, database_template_applied: true }
      }
    })
    this.tx.commit({ author, operations })
    for (const link of links) this.updateDatabaseRowProperty(id, link.property, link.value, author)
    return this.getBlock(id)!
  }

  createDatabaseRow(
    collectionId: string,
    initialProperties: BlockProperties = {},
    title = '',
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    return this.insertDatabaseRow(collectionId, randomUUID(), initialProperties, title, author)
  }

  private insertDatabaseRow(
    collectionId: string,
    id: string,
    initialProperties: BlockProperties,
    title: string,
    author: TransactionAuthor
  ): BlockRecord {
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    if (!collection) throw new Error(`Collection not found: ${collectionId}`)

    const now = Date.now()
    const props: BlockProperties = {
      ...initialProperties,
      title: initialProperties.title ?? plainTextToRichText(title)
    }
    const hierarchy = getDatabaseSubItems(collection)
    if (hierarchy && (Object.hasOwn(props, hierarchy.parent_property) || Object.hasOwn(props, hierarchy.children_property))) {
      throw new Error('Use the parent or sub-item action to change the task hierarchy')
    }
    const dependencies = getDatabaseDependencies(collection)
    if (dependencies && (Object.hasOwn(props, dependencies.predecessor_property) || Object.hasOwn(props, dependencies.successor_property))) {
      throw new Error('Use a dependency relation to link tasks')
    }

    const ops: Operation[] = []
    // Auto-increment unique_id if schema contains one
    const uniqueProp = Object.values(collection.schema).find((p) => p.type === 'unique_id')
    if (uniqueProp) {
      const nextNum = Number(collection.format.next_unique_id ?? 1)
      const prefix = uniqueProp.unique_id?.prefix ? `${uniqueProp.unique_id.prefix}-` : ''
      props[uniqueProp.id] = `${prefix}${nextNum}`
      ops.push({
        table: 'collection',
        id: collectionId,
        path: ['format'],
        command: 'update',
        args: { next_unique_id: nextNum + 1 }
      })
    }

    const row: BlockRecord = {
      id,
      type: 'page',
      parent_id: collectionId,
      parent_table: 'collection',
      content: [],
      properties: props,
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    ops.push({ table: 'block', id, path: [], command: 'set', args: row })

    this.tx.commit({
      author,
      label: `New database item "${title || 'Untitled'}"`,
      operations: ops
    })

    return this.getBlock(id)!
  }

  duplicateDatabaseRows(
    collectionId: string, rowIds: string[], viewId?: string, author: TransactionAuthor = 'user'
  ): BlockRecord[] {
    if (!Array.isArray(rowIds)) throw new Error('Expected database row IDs')
    if (!rowIds.length) return []
    return this.tx.runCommand(author, 'Duplicate database records', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      const view = viewId === undefined ? undefined : this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (viewId !== undefined && (!view?.alive || view.collection_id !== collectionId || view.type !== 'table')) {
        throw new Error('Table view unavailable')
      }
      const rows = this.tx.getCollectionRows(collectionId)
      const ordered = view ? applyTableOrder(rows, view.format.table_order) : rows
      const selected = new Set(rowIds)
      const sources = ordered.filter(row => row.type === 'page' && selected.has(row.id)).map(row => row.id)
      if (sources.length !== selected.size) throw new Error('A selected record is unavailable')

      const hierarchy = getDatabaseSubItems(collection)
      const branchIds = new Set(hierarchy ? sources.flatMap(id => this.databaseSubItemBranch(this.getBlock(id)!, hierarchy)) : sources)
      const plan = planDuplicateBlocks(this, ordered.filter(row => branchIds.has(row.id)).map(row => row.id))
      const rootIds = [...branchIds].map(id => plan.copies.get(id)!)
      const roots = new Set(rootIds)
      const links: Array<{ rowId: string; property: string; targets: string[] }> = []
      const body: Operation[] = []
      for (const operation of plan.operations) {
        if (operation.table !== 'block' || !roots.has(operation.id)) {
          body.push(operation)
          continue
        }

        const copy = operation.args as BlockRecord
        const properties: BlockProperties = { title: copy.properties.title }
        for (const [key, value] of Object.entries(copy.properties)) {
          const property = Object.hasOwn(collection.schema, key) ? collection.schema[key] : undefined
          if (!property || property.relation?.sub_item_role === 'children' ||
              ['formula', 'rollup', 'unique_id', 'created_time', 'last_edited_time'].includes(property.type)) continue
          if (property.relation?.dependency_role) {
            if (property.relation.dependency_role === 'predecessor' && Array.isArray(value)) {
              const targets = value.filter((target): target is string => typeof target === 'string' && roots.has(target))
              if (targets.length) links.push({ rowId: copy.id, property: key, targets })
            }
            continue
          }
          if (property.type === 'relation') {
            if (Array.isArray(value) && value.length) links.push({ rowId: copy.id, property: key, targets: value })
          } else {
            properties[key] = value
          }
        }
        this.insertDatabaseRow(collectionId, copy.id, properties, '', author)
        body.push({
          table: 'block', id: copy.id, path: [], command: 'update', args: { content: copy.content, format: copy.format }
        })
      }
      if (view) {
        const order = ordered.flatMap(row => branchIds.has(row.id) ? [row.id, plan.copies.get(row.id)!] : [row.id])
        body.push({ table: 'collection_view', id: view.id, path: ['format', 'table_order'], command: 'set', args: order })
      }
      this.tx.commit({ author, operations: body })
      for (const link of links) this.updateDatabaseRowProperty(link.rowId, link.property, link.targets, author)
      return sources.map(id => this.getBlock(plan.copies.get(id)!)!)
    })
  }

  previewDatabaseRowMove(sourceId: string, rowIds: string[], destinationId: string): DatabaseRowMovePreview {
    return this.planDatabaseRowMove(sourceId, rowIds, destinationId).preview
  }

  moveDatabaseRows(sourceId: string, rowIds: string[], destinationId: string, expectedToken: string): void {
    this.tx.runCommand('user', 'Move database records', () => {
      const { preview, rows, source, destination, plans, choices, detached, parentLinks, dependencyLinks } =
        this.planDatabaseRowMove(sourceId, rowIds, destinationId)
      if (preview.token !== expectedToken) throw new Error('Records or databases changed. Review the move again.')
      if (parentLinks.size) this.setDatabaseSubItems(destination.id, true)
      if (dependencyLinks.size) this.setDatabaseDependencies(destination.id, true)
      const target = this.tx.getRecord<CollectionRecord>('collection', destination.id)!
      const hierarchy = getDatabaseSubItems(target)
      const dependencies = getDatabaseDependencies(target)
      const operations: Operation[] = [...detached]
      for (const [id, property] of choices) operations.push({ table: 'collection', id: target.id, path: ['schema', id], command: 'set', args: property })

      const unique = Object.values(target.schema).find(property => property.type === 'unique_id')
      let nextId = Number(target.format.next_unique_id ?? 1)
      for (const row of rows) {
        const { properties } = plans.get(row.id)!
        if (unique) properties[unique.id] = (unique.unique_id?.prefix ? unique.unique_id.prefix + '-' : '') + nextId++
        operations.push({ table: 'block', id: row.id, path: [], command: 'update', args: { parent_id: target.id, properties } })
      }
      if (unique) operations.push({ table: 'collection', id: target.id, path: ['format', 'next_unique_id'], command: 'set', args: nextId })
      const moved = new Set(rows.map(row => row.id))
      for (const { id } of this.db.all<{ id: string }>('SELECT id FROM collection_views WHERE collection_id = ?', source.id)) {
        const view = this.tx.getRecord<CollectionViewRecord>('collection_view', id)!
        for (const key of ['table_order', 'board_order', 'gallery_order', 'sub_items_collapsed'] as const) {
          const order = view.format[key]
          if (Array.isArray(order) && order.some(rowId => moved.has(rowId))) {
            operations.push({ table: 'collection_view', id, path: ['format', key], command: 'set', args: order.filter(rowId => !moved.has(rowId)) })
          }
        }
      }
      this.tx.commit({ author: 'user', operations })
      for (const [rowId, plan] of plans) {
        for (const link of plan.links) this.updateDatabaseRowProperty(rowId, link.propertyId, link.ids)
        const parent = parentLinks.get(rowId)
        if (parent && hierarchy) this.updateDatabaseRowProperty(rowId, hierarchy.parent_property, [parent])
        const blockedBy = dependencyLinks.get(rowId)
        if (blockedBy && dependencies) this.updateDatabaseRowProperty(rowId, dependencies.predecessor_property, blockedBy)
      }
    })
  }

  private planDatabaseRowMove(sourceId: string, rowIds: string[], destinationId: string) {
    if (sourceId === destinationId || !Array.isArray(rowIds) || !rowIds.length || rowIds.some(id => typeof id !== 'string')) {
      throw new Error('Choose records and a different database')
    }
    const source = this.tx.getRecord<CollectionRecord>('collection', sourceId)
    const destination = this.tx.getRecord<CollectionRecord>('collection', destinationId)
    if (!source?.alive || !this.linkedDatabaseOwner(source) || !destination?.alive) throw new Error('Database unavailable')
    const owner = this.linkedDatabaseOwner(destination)?.owner
    if (!owner) throw new Error('Destination unavailable')

    const hierarchy = getDatabaseSubItems(source)
    const dependencies = getDatabaseDependencies(source)
    const ids = new Set<string>()
    for (const rowId of rowIds) {
      const row = this.liveSubItemRow(source, rowId)
      for (const id of hierarchy ? this.databaseSubItemBranch(row, hierarchy) : [row.id]) ids.add(id)
    }
    const visited = new Set<string>()
    for (let parent: BlockRecord | undefined = owner; parent;) {
      if (ids.has(parent.id) || visited.has(parent.id)) throw new Error('A record cannot move into a database it contains')
      visited.add(parent.id)
      if (parent.parent_table === 'block') parent = this.getBlock(parent.parent_id)
      else if (parent.parent_table === 'collection') {
        const collection = this.tx.getRecord<CollectionRecord>('collection', parent.parent_id)
        parent = collection && this.getBlock(collection.parent_id)
      } else break
    }

    const rows = [...ids].map(id => this.liveSubItemRow(source, id))
    const relatedCollections = new Map<string, CollectionRecord | undefined>([[sourceId, source], [destinationId, destination]])
    const { plans, choices, unmatched } = planDatabaseRowCells(source, destination, rows, id => {
      const row = this.getBlock(id)
      if (!row?.alive || row.parent_table !== 'collection') return
      if (!relatedCollections.has(row.parent_id)) {
        relatedCollections.set(row.parent_id, this.tx.getRecord<CollectionRecord>('collection', row.parent_id))
      }
      const owner = relatedCollections.get(row.parent_id)
      if (owner?.alive && !owner.template_pages.includes(id)) return row
    })
    const parentLinks = new Map<string, string>()
    const dependencyLinks = new Map<string, string[]>()
    for (const row of rows) {
      const parent = hierarchy && subItemParentId(row, hierarchy)
      if (parent && ids.has(parent)) parentLinks.set(row.id, parent)
      if (dependencies) {
        const before = taskDependencyIds(row, dependencies.predecessor_property)
        const after = taskDependencyIds(row, dependencies.successor_property)
        const together = before.filter(id => ids.has(id))
        if (together.length) dependencyLinks.set(row.id, together)
        if (before.length !== together.length) unmatched.add(source.schema[dependencies.predecessor_property].name)
        if (after.some(id => !ids.has(id))) unmatched.add(source.schema[dependencies.successor_property].name)
      }
    }

    const detached: Operation[] = []
    const previousLinks: Array<[string, string, string[]]> = []
    let detachedLinks = 0
    const related = this.db.all<{ id: string }>(`SELECT c.id FROM collections c WHERE EXISTS (
      SELECT 1 FROM json_each(c.schema) p WHERE json_extract(p.value, '$.relation.collection_id') = ?
    ) ORDER BY c.id`, sourceId)
    for (const { id } of related) {
      const collection = this.tx.getRecord<CollectionRecord>('collection', id)!
      const fields = collectionRelations(collection).filter(property => property.relation?.collection_id === sourceId)
      for (const row of this.tx.getCollectionRows(id, true, true)) {
        if (ids.has(row.id)) continue
        for (const property of fields) {
          const before = taskDependencyIds(row, property.id)
          const after = before.filter(link => !ids.has(link))
          if (after.length === before.length) continue
          detachedLinks += before.length - after.length
          previousLinks.push([row.id, property.id, before])
          detached.push({ table: 'block', id: row.id, path: ['properties', property.id], command: 'set', args: after })
        }
      }
    }
    const unmatchedProperties = [...unmatched].sort()
    const token = createHash('sha256').update(JSON.stringify([
      source.id, source.version, destination.id, destination.version, rows.map(row => [row.id, row.version]),
      previousLinks, unmatchedProperties, [...plans].map(([id, plan]) => [id, plan.links])
    ])).digest('hex')
    const preview: DatabaseRowMovePreview = { recordCount: rows.length, unmatchedProperties, detachedLinks, token }
    return { preview, source, destination, rows, plans, choices, detached, parentLinks, dependencyLinks }
  }

  moveTableRow(viewId: string, rowId: string, targetId: string, side: 'before' | 'after'): void {
    this.moveManuallyOrderedRecord('table', viewId, rowId, targetId, side)
  }

  moveGalleryCard(viewId: string, rowId: string, targetId: string, side: 'before' | 'after'): void {
    this.moveManuallyOrderedRecord('gallery', viewId, rowId, targetId, side)
  }

  private moveManuallyOrderedRecord(type: 'table' | 'gallery', viewId: string, rowId: string, targetId: string, side: 'before' | 'after'): void {
    if (side !== 'before' && side !== 'after') throw new Error('Invalid table row placement')
    const orderKey = type === 'table' ? 'table_order' : 'gallery_order'
    this.tx.runGrouped('user', type === 'table' ? 'Move table row' : 'Move gallery card', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || view.type !== type) throw new Error(type === 'table' ? 'Table view unavailable' : 'Gallery view unavailable')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      if (rowId === targetId || view.query.sorts?.length) return

      // A filter or search only changes visibility. Splice the source into the full collection order.
      const rows = this.db.all<{ id: string }>(
        `SELECT id FROM blocks WHERE parent_table = 'collection' AND parent_id = ? AND alive = 1
         ORDER BY created_time ASC, rowid ASC`, collection.id
      )
      const templates = new Set(collection.template_pages)
      const ids = applyTableOrder(rows.filter(row => !templates.has(row.id)), view.format[orderKey]).map(row => row.id)
      const from = ids.indexOf(rowId)
      const target = ids.indexOf(targetId)
      if (from === -1 || target === -1) throw new Error('Source and target must be live rows in this database')
      const insertion = target + (side === 'after' ? 1 : 0) - (from < target ? 1 : 0)
      if (insertion === from) return
      ids.splice(from, 1)
      ids.splice(insertion, 0, rowId)
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection_view', id: viewId, path: ['format', orderKey], command: 'set', args: ids }]
      })
    })
  }

  moveBoardRow(viewId: string, rowId: string, group: string | null, beforeId: string | null,
    expectedPropertyId?: string | null, sourceGroup?: string | null, subgroupMove?: BoardSubgroupMove): void {
    this.tx.runGrouped('user', 'Move board card', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || view.type !== 'board') throw new Error('Board view unavailable')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      const row = this.getBlock(rowId)
      if (!collection?.alive || !row?.alive || row.type !== 'page' || row.parent_table !== 'collection' ||
          row.parent_id !== collection.id || collection.template_pages.includes(rowId)) throw new Error('Board row unavailable')
      const property = getBoardGroupingProperty(collection.schema, view.query.group_by?.property)
      if (expectedPropertyId !== undefined && expectedPropertyId !== (property?.id ?? null)) {
        throw new Error('Board grouping changed. Try the move again.')
      }
      const secondary = getBoardSubgroupProperty(collection.schema, view.query.sub_group_by?.property, property?.id)
      if ((secondary || subgroupMove) && subgroupMove?.propertyId !== (secondary?.id ?? null)) {
        throw new Error('Board sub-grouping changed. Try the move again.')
      }
      if (subgroupMove && ((subgroupMove.source !== null && typeof subgroupMove.source !== 'string') ||
          (subgroupMove.target !== null && typeof subgroupMove.target !== 'string'))) throw new Error('Invalid board sub-group')
      if (row.format.page_locked) throw new Error('This board record is locked')
      const fields = [
        { property, source: sourceGroup, destination: group },
        { property: secondary, source: subgroupMove?.source, destination: subgroupMove?.target ?? null }
      ].map(field => {
        const known = new Set(field.property?.options?.map(option => option.value))
        const multiple = field.property?.type === 'multi_select'
        return { ...field, known, multiple, groupsOf: (record?: BlockRecord) =>
          getBoardRowGroups(field.property && record?.properties[field.property.id], known, multiple) }
      })
      const patch: BlockProperties = {}
      for (const field of fields) {
        const { property, source, destination, known, multiple, groupsOf } = field
        if (destination !== null && !known.has(destination)) throw new Error('Unknown board group')
        if (!property) continue
        const groups = groupsOf(row)
        if ((multiple || source !== undefined) && (source === undefined || !groups.includes(source))) {
          throw new Error('Board card group changed. Try the move again.')
        }
        if (multiple && source !== destination) {
          const raw = row.properties[property.id]
          const retained = (Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : []).filter(value => value !== source)
          if (destination !== null && !retained.includes(destination)) retained.push(destination)
          patch[property.id] = retained
        } else if (!multiple && !groups.includes(destination)) {
          patch[property.id] = destination
        }
      }
      const operations: Operation[] = Object.keys(patch).length ?
        [{ table: 'block', id: rowId, path: ['properties'], command: 'update', args: patch }] : []
      if (!view.query.sorts?.length) {
        const templates = new Set(collection.template_pages)
        const rows = this.db.all<{ id: string }>(
          `SELECT id FROM blocks WHERE parent_table = 'collection' AND parent_id = ? AND alive = 1 AND type = 'page'
           ORDER BY created_time ASC, rowid ASC`, collection.id
        ).filter(record => !templates.has(record.id))
        const order = applyTableOrder(rows, view.format.board_order).map(record => record.id)
        if (beforeId === rowId) return
        if (beforeId !== null) {
          const neighbor = this.getBlock(beforeId)
          if (!order.includes(beforeId) || fields.some(field => !field.groupsOf(neighbor).includes(field.destination))) {
            throw new Error('Board destination changed. Try the move again.')
          }
        }
        const next = order.filter(id => id !== rowId)
        next.splice(beforeId === null ? next.length : next.indexOf(beforeId), 0, rowId)
        if (next.some((id, index) => id !== order[index])) {
          operations.push({ table: 'collection_view', id: viewId, path: ['format', 'board_order'], command: 'set', args: next })
        }
      }
      if (operations.length) this.tx.commit({ author: 'user', operations })
    })
  }

  deleteDatabaseRows(collectionId: string, rowIds: string[]): void {
    if (!Array.isArray(rowIds)) throw new Error('Expected an array of database row IDs')
    if (!rowIds.length) return
    this.tx.runGrouped('user', 'Move database rows to trash', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      const ids = [...new Set(rowIds)]
      for (const id of ids) {
        if (typeof id !== 'string' || !id) throw new Error('Invalid database row ID')
        const row = this.getBlock(id)
        if (!row?.alive || row.type !== 'page' || row.parent_table !== 'collection' || row.parent_id !== collectionId) {
          throw new Error(`Not a live row of this database: ${id}`)
        }
      }
      this.batchTrashBlocks(ids)
    })
  }

  updateDatabaseRowProperties(
    collectionId: string,
    changes: DatabaseCellChange[],
    createRowIds: string[] = [],
    options?: DatabaseCellUpdateOptions,
    author: TransactionAuthor = 'user'
  ): void {
    if (!Array.isArray(changes)) throw new Error('Expected an array of cell changes')
    if (!Array.isArray(createRowIds)) throw new Error('Expected an array of new row IDs')
    if (!changes.length && !createRowIds.length) return
    this.tx.runCommand(author, 'Edit table cells', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      for (const id of createRowIds) {
        if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
          throw new Error('Expected a new row ID generated by randomUUID()')
        }
        // Check inside the write transaction, including trashed blocks and earlier IDs in this batch.
        const used = this.db.get(
          `SELECT id FROM blocks WHERE id = ? UNION ALL SELECT id FROM collections WHERE id = ?
           UNION ALL SELECT id FROM collection_views WHERE id = ? UNION ALL SELECT id FROM spaces WHERE id = ?
           UNION ALL SELECT id FROM comments WHERE id = ? LIMIT 1`, id, id, id, id, id
        )
        if (used) throw new Error(`Row ID already in use: ${id}`)
        this.insertDatabaseRow(collectionId, id, {}, '', author)
      }

      const patches = new Map<string, BlockProperties>()
      const changedChoices = new Map<string, PropertySchema>()
      for (const change of changes) {
        const { rowId, propertyId, value, expected } = change
        if (!patches.has(rowId)) {
          const row = this.getBlock(rowId)
          if (!row?.alive || row.parent_table !== 'collection' || row.parent_id !== collectionId) {
            throw new Error(`Invalid database row: ${rowId}`)
          }
          patches.set(rowId, Object.create(null) as BlockProperties)
        }
        if (!Object.hasOwn(collection.schema, propertyId)) throw new Error(`Unknown property: ${propertyId}`)
        const prop = changedChoices.get(propertyId) ?? collection.schema[propertyId]
        if (Object.hasOwn(change, 'expected')) {
          const row = this.editableSelectionPage(rowId)
          if (!isDeepStrictEqual(row.properties[propertyId], expected)) throw new Error(`${prop.name} changed. Review the current value and try again.`)
        }
        const planned = options?.createMissingSelectOptions === true ? planPastedChoices(prop, value) : { property: prop, value }
        if (planned.property !== prop) changedChoices.set(propertyId, planned.property)
        const normalized = normalizeBatchCell(planned.property, planned.value)
        if (prop.type === 'relation') {
          for (const id of normalized as string[]) {
            const target = this.getBlock(id)
            if (!target?.alive || target.parent_table !== 'collection' || target.parent_id !== prop.relation?.collection_id) {
              throw new Error(`Invalid relation target: ${id}`)
            }
          }
          this.updateDatabaseRowProperty(rowId, propertyId, normalized, author)
        } else {
          patches.get(rowId)![propertyId] = normalized
        }
      }
      if (changedChoices.size) {
        this.tx.commit({
          author,
          operations: Array.from(changedChoices, ([id, property]) => ({
            table: 'collection', id: collectionId, command: 'set', path: ['schema', id], args: property
          }))
        })
      }
      const dependencies = getDatabaseDependencies(collection)
      const scheduling = getDependencyScheduling(collection, dependencies)
      if (dependencies?.enabled && scheduling && scheduling.mode !== 'manual' &&
          [...patches.values()].some(patch => Object.hasOwn(patch, scheduling.date_property))) {
        this.commitScheduledPropertyPatches(collection, patches, author)
        return
      }
      for (const [rowId, patch] of patches) {
        if (Object.keys(patch).length) this.updateBlockProperties(rowId, patch, author)
      }
    })
  }

  private commitScheduledPropertyPatches(collection: CollectionRecord, patches: ReadonlyMap<string, BlockProperties>, author: TransactionAuthor): void {
    const dependencies = getDatabaseDependencies(collection)
    const scheduling = getDependencyScheduling(collection, dependencies)
    const operations: Operation[] = []
    const edits = new Map<string, unknown>()
    for (const [id, patch] of patches) {
      if (!Object.keys(patch).length) continue
      operations.push({ table: 'block', id, path: ['properties'], command: 'update', args: patch })
      if (scheduling && Object.hasOwn(patch, scheduling.date_property)) edits.set(id, patch[scheduling.date_property])
    }
    if (dependencies?.enabled && scheduling && scheduling.mode !== 'manual' && edits.size) {
      const templates = new Set(collection.template_pages)
      const shifted = planDependencyDateShifts(dependencies, scheduling, edits, id => {
        const row = this.getBlock(id)
        return row?.parent_table === 'collection' && row.parent_id === collection.id && !templates.has(id) ? row : undefined
      })
      for (const [id, value] of shifted) operations.push({ table: 'block', id,
        path: ['properties', scheduling.date_property], command: 'set', args: value })
    }
    if (operations.length) this.tx.commit({ author, operations })
  }

  updateDatabaseRowProperty(
    rowBlockId: string,
    propertyId: string,
    value: unknown,
    author: TransactionAuthor = 'user'
  ): BlockRecord {
    const row = this.getBlock(rowBlockId)
    if (!row) throw new Error(`Row block not found: ${rowBlockId}`)
    if (row.parent_table === 'collection') {
      const collection = this.tx.getRecord<CollectionRecord>('collection', row.parent_id)
      const subItems = collection && getDatabaseSubItems(collection)
      if (subItems && (propertyId === subItems.parent_property || propertyId === subItems.children_property)) {
        return this.updateSubItemRelation(rowBlockId, propertyId, value, author)
      }
      const property = collection?.schema[propertyId]
      const relation = property?.type === 'relation' ? property.relation : undefined
      if (relation?.dual_property && relation.synced_property_id && !collection?.template_pages.includes(rowBlockId)) {
        return this.writeBidirectionalRelation(rowBlockId, propertyId, value, author)
      }
      if (relation?.dependency_role) throw new Error('Templates cannot link task dependencies')
    }

    const patch: BlockProperties =
      propertyId === 'title'
        ? {
            title:
              typeof value === 'string'
                ? plainTextToRichText(value)
                : (value as BlockProperties['title'])
          }
        : { [propertyId]: value }

    return this.updateBlockProperties(rowBlockId, patch, author)
  }

  setDatabaseAttachments(rowId: string, propertyId: string, expected: string[], inputs: DatabaseAttachmentInput[]): string[] {
    return this.tx.runCommand('user', 'Edit database attachments', () => {
      const row = this.editableSelectionPage(rowId)
      const collection = row.parent_table === 'collection' && this.tx.getRecord<CollectionRecord>('collection', row.parent_id)
      if (row.type !== 'page' || !collection || !Object.hasOwn(collection.schema, propertyId) ||
          collection.schema[propertyId].type !== 'files') throw new Error('This attachment property is unavailable')
      const previous = readDatabaseAttachments(row.properties[propertyId])
      if (!isDeepStrictEqual(previous, expected)) throw new Error('Attachments changed. Review the updated list and try again.')
      const next = this.storeDatabaseAttachments(inputs, previous)
      if (!isDeepStrictEqual(previous, next)) this.updateBlockProperties(rowId, { [propertyId]: next })
      return next
    })
  }

  private storeDatabaseAttachments(inputs: DatabaseAttachmentInput[], previous: readonly string[] = []): string[] {
    if (!Array.isArray(inputs)) throw new Error('Expected a list of attachments')
    return inputs.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid attachment')
      if ('source' in item) {
        if (previous.includes(item.source)) return item.source
        const link = externalAttachmentUrl(item.source)
        if (link) return link
        throw new Error('Enter a valid HTTP or HTTPS link')
      }
      const file = item.file
      if (!file || typeof file.filename !== 'string' || !file.filename.trim() ||
          typeof file.mimeType !== 'string' || !(file.data instanceof Uint8Array)) throw new Error('Invalid file')
      return AssetStore.getProtocolUrl(this.assets.putAsset(file).id)
    })
  }

  private writeBidirectionalRelation(rowId: string, propertyId: string, value: unknown, author: TransactionAuthor): BlockRecord {
    return this.tx.runCommand(author, 'Update bidirectional relation', () => {
      const row = this.getBlock(rowId)
      const collection = row?.parent_table === 'collection' ? this.tx.getRecord<CollectionRecord>('collection', row.parent_id) : undefined
      const property = collection?.schema[propertyId]
      const relation = property?.type === 'relation' ? property.relation : undefined
      const mirror = relation?.synced_property_id
      if (!row || !collection?.alive || !relation?.dual_property || !mirror) throw new Error('Relation unavailable')

      const previous = new Set(taskDependencyIds(row, propertyId))
      const next = new Set(Array.isArray(value) ? value.map(String) : [])
      const added = [...next].filter(id => !previous.has(id))
      if (relation.dependency_role) {
        if (!row.alive || row.type !== 'page' || collection.template_pages.includes(row.id) || !getDatabaseDependencies(collection)) {
          throw new Error('Task dependencies unavailable')
        }
        if (!Array.isArray(value) || value.some(id => typeof id !== 'string')) throw new Error('Expected task IDs')
        this.assertTaskDependencyPaths(collection, row.id, propertyId, added)
      }

      const operations: Operation[] = [{
        table: 'block', id: row.id, path: ['properties'], command: 'update', args: { [propertyId]: [...next] }
      }]
      for (const id of added) {
        const target = this.getBlock(id)
        if (!target?.alive || target.parent_table !== 'collection' || target.parent_id !== relation.collection_id) {
          throw new Error(`Invalid relation target: ${id}`)
        }
        const links = taskDependencyIds(target, mirror)
        if (!links.includes(row.id)) operations.push({
          table: 'block', id, path: ['properties'], command: 'update', args: { [mirror]: [...links, row.id] }
        })
      }
      for (const id of previous) {
        if (next.has(id)) continue
        const target = this.getBlock(id)
        if (target?.parent_table !== 'collection' || target.parent_id !== relation.collection_id) continue
        operations.push({ table: 'block', id, path: ['properties'], command: 'update',
          args: { [mirror]: taskDependencyIds(target, mirror).filter(link => link !== row.id) } })
      }
      this.tx.commit({ author, operations })
      return this.getBlock(row.id)!
    })
  }

  private assertTaskDependencyPaths(collection: CollectionRecord, rowId: string, propertyId: string, added: string[]): void {
    for (const id of added) this.liveSubItemRow(collection, id)
    const visited = new Set<string>()
    const pending = [...added]
    while (pending.length) {
      const id = pending.pop()!
      if (id === rowId) throw new Error('This link would create a circular task dependency')
      if (visited.has(id)) continue
      visited.add(id)
      const row = this.getBlock(id)
      // Include trashed tasks so restoring a task cannot turn a previously valid schedule into a cycle.
      if (row?.parent_table === 'collection' && row.parent_id === collection.id) {
        for (const linked of taskDependencyIds(row, propertyId)) pending.push(linked)
      }
    }
  }

  setDatabaseSubItems(collectionId: string, enabled: boolean): void {
    this.tx.runCommand('user', enabled ? 'Enable sub-items' : 'Turn off sub-items', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive || typeof enabled !== 'boolean') throw new Error('Database unavailable')
      const previous = getDatabaseSubItems(collection)
      if (Boolean(previous?.enabled) === enabled) return
      const operations: Operation[] = []
      let config: DatabaseSubItems
      if (previous) config = { ...previous, enabled }
      else {
        const [parent, children] = taskRelationPair(collection, ['Parent item', { sub_item_role: 'parent' }], ['Sub-items', { sub_item_role: 'children' }])
        for (const property of [parent, children]) {
          operations.push({ table: 'collection', id: collectionId, path: ['schema', property.id], command: 'set', args: property })
        }
        config = { enabled, parent_property: parent.id, children_property: children.id }
      }
      operations.push({ table: 'collection', id: collectionId, path: ['format', 'sub_items'], command: 'set', args: config })
      this.tx.commit({ author: 'user', operations })
    })
  }

  setDatabaseDependencies(collectionId: string, enabled: boolean): void {
    this.tx.runCommand('user', enabled ? 'Enable task dependencies' : 'Turn off task dependencies', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive || typeof enabled !== 'boolean') throw new Error('Database unavailable')
      const previous = getDatabaseDependencies(collection)
      if (Boolean(previous?.enabled) === enabled) return
      const operations: Operation[] = []
      let config: DatabaseDependencies
      if (previous) config = { ...previous, enabled }
      else {
        const [predecessor, successor] = taskRelationPair(collection,
          ['Blocked by', { dependency_role: 'predecessor' }], ['Blocking', { dependency_role: 'successor' }])
        for (const property of [predecessor, successor]) {
          operations.push({ table: 'collection', id: collectionId, path: ['schema', property.id], command: 'set', args: property })
        }
        config = { enabled, predecessor_property: predecessor.id, successor_property: successor.id }
      }
      operations.push({ table: 'collection', id: collectionId, path: ['format', 'dependencies'], command: 'set', args: config })
      this.tx.commit({ author: 'user', operations })
    })
  }

  updateDatabaseDependencyScheduling(collectionId: string, settings: DependencyScheduling): void {
    this.tx.runCommand('user', 'Change dependency scheduling', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      const config = getDatabaseDependencies(collection)
      if (!config?.enabled) throw new Error('Task dependencies unavailable')
      if (!isDependencyScheduling(settings) || !Object.hasOwn(collection.schema, settings.date_property) ||
          collection.schema[settings.date_property].type !== 'date') throw new Error('Choose a date property and scheduling rule')
      const next = { mode: settings.mode, date_property: settings.date_property, avoid_weekends: settings.avoid_weekends }
      if (isDeepStrictEqual(config.scheduling, next)) return
      this.tx.commit({ author: 'user', operations: [{ table: 'collection', id: collectionId,
        path: ['format', 'dependencies', 'scheduling'], command: 'set', args: next }] })
    })
  }

  updateDatabaseSubItemView(viewId: string, edit: SubItemViewEdit): CollectionViewRecord {
    return this.tx.runCommand('user', 'Update sub-item view', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      const kind = subItemViewKind(view?.type)
      if (!view?.alive || !collection?.alive || !getDatabaseSubItems(collection)?.enabled || !kind) {
        throw new Error('Sub-item settings unavailable')
      }
      let key: string
      let value: string | string[]
      if (edit.kind === 'display' && (edit.display === kind || edit.display === 'flat')) {
        key = 'sub_items_display'
        value = edit.display
      } else if (kind === 'nested' && edit.kind === 'filter' && ['all', 'parents', 'children'].includes(edit.filter)) {
        key = 'sub_items_filter'
        value = edit.filter
      } else if (kind === 'nested' && edit.kind === 'collapse' && typeof edit.collapsed === 'boolean') {
        this.liveSubItemRow(collection, edit.rowId)
        const ids = new Set(view.format.sub_items_collapsed ?? [])
        if (edit.collapsed) ids.add(edit.rowId)
        else ids.delete(edit.rowId)
        key = 'sub_items_collapsed'
        value = [...ids]
      } else throw new Error('Invalid sub-item view setting')
      if (!isDeepStrictEqual(view.format[key], value)) {
        this.tx.commit({ author: 'user', operations: [{ table: 'collection_view', id: viewId, path: ['format', key], command: 'set', args: value }] })
      }
      return this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    })
  }

  private liveSubItemRow(collection: CollectionRecord, id: string): BlockRecord {
    const row = this.getBlock(id)
    if (!row?.alive || row.type !== 'page' || row.parent_table !== 'collection' ||
        row.parent_id !== collection.id || collection.template_pages.includes(id)) {
      throw new Error('Choose a live record in this database')
    }
    return row
  }

  private subItemChildren(row: BlockRecord, config: DatabaseSubItems): string[] {
    const raw = row.properties[config.children_property]
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []
  }

  private databaseSubItemBranch(root: BlockRecord, config: DatabaseSubItems): string[] {
    const seen = new Set([root.id])
    const pending = [root]
    for (const row of pending) {
      for (const id of this.subItemChildren(row, config)) {
        if (seen.has(id)) continue
        const child = this.getBlock(id)
        if (!child?.alive || child.parent_table !== 'collection' || child.parent_id !== root.parent_id ||
            subItemParentId(child, config) !== row.id) continue
        seen.add(id)
        pending.push(child)
      }
    }
    return [...seen]
  }

  private updateSubItemRelation(rowId: string, propertyId: string, value: unknown, author: TransactionAuthor): BlockRecord {
    return this.tx.runCommand(author, 'Update task hierarchy', () => {
      const record = this.getBlock(rowId)
      const collection = record && this.tx.getRecord<CollectionRecord>('collection', record.parent_id)
      const config = collection?.alive && getDatabaseSubItems(collection)
      if (!config || !collection) throw new Error('Task hierarchy unavailable')
      const row = this.liveSubItemRow(collection, rowId)
      if (!Array.isArray(value) || value.some(id => typeof id !== 'string')) throw new Error('Expected record IDs')
      const ids = [...new Set<string>(value)]
      if (propertyId === config.parent_property) {
        if (ids.length > 1) throw new Error('A sub-item can have one parent')
        this.writeSubItemParent(collection, config, row, ids[0], author)
      } else if (propertyId === config.children_property) {
        const desired = new Set(ids)
        for (const id of this.subItemChildren(row, config)) {
          const child = this.getBlock(id)
          if (!desired.has(id) && child?.alive && child.parent_id === collection.id && subItemParentId(child, config) === rowId) {
            this.writeSubItemParent(collection, config, child, undefined, author)
          }
        }
        for (const id of ids) this.writeSubItemParent(collection, config, this.liveSubItemRow(collection, id), rowId, author)
      } else throw new Error('Task hierarchy property unavailable')
      return this.getBlock(rowId)!
    })
  }

  private writeSubItemParent(
    collection: CollectionRecord, config: DatabaseSubItems, row: BlockRecord, parentId: string | undefined, author: TransactionAuthor
  ): void {
    const previous = subItemParentId(row, config)
    if (previous === parentId) return
    const parent = parentId ? this.liveSubItemRow(collection, parentId) : undefined
    const visited = new Set([row.id])
    for (let ancestor = parent; ancestor; ) {
      if (visited.has(ancestor.id)) throw new Error('A task cannot be nested under itself or its descendants')
      visited.add(ancestor.id)
      const next = subItemParentId(ancestor, config)
      const record = next ? this.getBlock(next) : undefined
      ancestor = record?.parent_table === 'collection' && record.parent_id === collection.id ? record : undefined
    }
    const operations: Operation[] = [{
      table: 'block', id: row.id, path: ['properties', config.parent_property], command: 'set', args: parent ? [parent.id] : []
    }]
    const old = previous ? this.getBlock(previous) : undefined
    if (old?.parent_table === 'collection' && old.parent_id === collection.id) operations.push({
      table: 'block', id: old.id, path: ['properties', config.children_property], command: 'set',
      args: this.subItemChildren(old, config).filter(id => id !== row.id)
    })
    if (parent) operations.push({
      table: 'block', id: parent.id, path: ['properties', config.children_property], command: 'set',
      args: [...new Set([...this.subItemChildren(parent, config), row.id])]
    })
    this.tx.commit({ author, operations })
  }

  setDatabaseRelationLink(rowId: string, propertyId: string, targetId: string, linked: boolean): BlockRecord {
    return this.tx.runCommand('user', linked ? 'Link database record' : 'Unlink database record', () => {
      const row = this.getBlock(rowId)
      const collection = row?.parent_table === 'collection' ? this.tx.getRecord<CollectionRecord>('collection', row.parent_id) : undefined
      const property = collection?.alive && Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      if (!row?.alive || row.type !== 'page' || !property || property.type !== 'relation' || !property.relation ||
          typeof linked !== 'boolean' || typeof targetId !== 'string') throw new Error('Relation unavailable')
      const raw = row.properties[propertyId]
      const ids = new Set(Array.isArray(raw) ? raw.map(String) : [])
      if (ids.has(targetId) === linked) return row
      if (linked) {
        const target = this.getBlock(targetId)
        const destination = this.tx.getRecord<CollectionRecord>('collection', property.relation.collection_id)
        if (!destination?.alive || !target?.alive || target.type !== 'page' || target.parent_table !== 'collection' ||
            target.parent_id !== destination.id || destination.template_pages.includes(targetId)) {
          throw new Error('The related record is unavailable')
        }
        if (propertyId === getDatabaseSubItems(collection!)?.parent_property) ids.clear()
        ids.add(targetId)
      } else ids.delete(targetId)
      return this.updateDatabaseRowProperty(row.id, propertyId, [...ids])
    })
  }

  createRelationProperty(
    sourceCollectionId: string,
    targetCollectionId: string,
    name: string,
    dualProperty = true,
    author: TransactionAuthor = 'user',
    placement?: DatabasePropertyPlacement
  ): CollectionRecord {
    return this.tx.runCommand(author, 'Create relation', () => {
      const source = this.tx.getRecord<CollectionRecord>('collection', sourceCollectionId)
      const target = this.tx.getRecord<CollectionRecord>('collection', targetCollectionId)
      if (!source?.alive || !target?.alive) throw new Error('Source or target collection not found')

      const sourcePropId = `rel_${randomUUID()}`
      const targetPropId = `rel_back_${randomUUID()}`

      const sourceProp: PropertySchema = {
        id: sourcePropId,
        name: name.trim() || target.name,
        type: 'relation',
        relation: {
          collection_id: targetCollectionId,
          dual_property: dualProperty && sourceCollectionId !== targetCollectionId,
          ...(dualProperty && sourceCollectionId !== targetCollectionId
            ? { synced_property_id: targetPropId }
            : {})
        }
      }

      const ops: Operation[] = [
        {
          table: 'collection',
          id: sourceCollectionId,
          path: ['schema', sourcePropId],
          command: 'set',
          args: sourceProp
        }
      ]

      if (dualProperty && sourceCollectionId !== targetCollectionId) {
        const mirroredProp: PropertySchema = {
          id: targetPropId,
          name: `Related ${source.name}`,
          type: 'relation',
          relation: {
            collection_id: sourceCollectionId,
            dual_property: true,
            synced_property_id: sourcePropId
          }
        }
        ops.push({
          table: 'collection',
          id: targetCollectionId,
          path: ['schema', targetPropId],
          command: 'set',
          args: mirroredProp
        })
      }

      if (placement) ops.push(this.placeDatabaseProperty(source, sourcePropId, placement))

      this.tx.commit({
        author,
        label: `Create relation "${sourceProp.name}"`,
        operations: ops
      })

      return this.tx.getRecord<CollectionRecord>('collection', sourceCollectionId)!
    })
  }

  private planDatabasePropertyConversion(collectionId: string, propertyId: string, targetType: PropertyType) {
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    if (!collection?.alive) throw new Error('Database unavailable')
    if (!Object.hasOwn(collection.schema, propertyId)) throw new Error(`Unknown property: ${propertyId}`)
    const property = collection.schema[propertyId]
    if (propertyId === 'title' || property.id !== propertyId) throw new Error('Cannot convert this property')
    if (!isConvertiblePropertyType(property.type) || !isConvertiblePropertyType(targetType)) {
      throw new Error(`Unsupported property conversion: ${property.type} → ${targetType}`)
    }
    if (property.type === targetType) {
      return { result: { rowsAffected: 0, valuesCleared: 0 } as PropertyConversionResult }
    }

    const views = this.db.all<{ id: string }>('SELECT id FROM collection_views WHERE collection_id = ? AND alive = 1', collectionId)
      .map(({ id }) => this.tx.getRecord<CollectionViewRecord>('collection_view', id)!)
    assertConversionDependencies(collectionId, propertyId, targetType, views, this.listCollections())
    const plan = planPropertyConversion(property, targetType, this.tx.getCollectionRows(collectionId, true, true))
    const result: PropertyConversionResult = { rowsAffected: plan.rowsAffected, valuesCleared: plan.valuesCleared }
    if (plan.valuesCleared) result.lossToken = propertyLossToken(collectionId, property, targetType, plan.atRisk)
    return { plan, result }
  }

  previewDatabasePropertyConversion(collectionId: string, propertyId: string, targetType: PropertyType): PropertyConversionResult {
    return this.db.runInTransaction(() =>
      this.planDatabasePropertyConversion(collectionId, propertyId, targetType).result, 'read')
  }

  convertDatabaseProperty(
    collectionId: string, propertyId: string, targetType: PropertyType, allowLoss = false, expectedLossToken?: string
  ): PropertyConversionResult {
    return this.tx.runGrouped('user', 'Convert database property', () => {
      const { plan, result } = this.planDatabasePropertyConversion(collectionId, propertyId, targetType)
      if (!plan) return result
      if (expectedLossToken !== undefined && result.lossToken !== expectedLossToken) {
        throw new Error('Conversion preview changed. Refresh the preview and confirm again.')
      }
      if (result.valuesCleared && allowLoss !== true) {
        throw new Error(`Conversion would clear ${result.valuesCleared} value(s); confirmation required`)
      }
      const operations: Operation[] = [{
        table: 'collection', id: collectionId, path: ['schema', propertyId], command: 'set', args: plan.property
      }]
      for (const change of plan.changes) {
        operations.push({ table: 'block', id: change.rowId, path: ['properties', propertyId], command: 'set', args: change.value })
      }
      this.tx.commit({ author: 'user', operations })
      return result
    })
  }

  private getChoiceProperty(collectionId: string, propertyId: string) {
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    if (!collection?.alive) throw new Error('Database unavailable')
    const property = Object.hasOwn(collection.schema, propertyId) ? collection.schema[propertyId] : undefined
    if (!property || !['select', 'multi_select', 'status'].includes(property.type)) {
      throw new Error('Expected a select, multi-select or status property')
    }
    return property
  }

  createDatabaseOption(collectionId: string, propertyId: string, name: string): void {
    this.tx.runCommand('user', 'Create database option', () => {
      const property = this.getChoiceProperty(collectionId, propertyId)
      const label = typeof name === 'string' && name.trim()
      if (!label) throw new Error('Option label must be nonempty')
      if (property.options?.some(option => option.value.trim().toLowerCase() === label.toLowerCase())) {
        throw new Error('Duplicate option label')
      }
      this.tx.commit({ author: 'user', operations: [{
        table: 'collection', id: collectionId, path: ['schema', propertyId], command: 'set', args: appendDatabaseOption(property, label)
      }] })
    })
  }

  createAndSelectDatabaseOption(collectionId: string, propertyId: string, rowId: string, name: string): void {
    this.tx.runGrouped('user', 'Create and select database option', () => {
      const property = this.getChoiceProperty(collectionId, propertyId)
      const row = this.getBlock(rowId)
      if (!row?.alive || row.type !== 'page' || row.parent_table !== 'collection' || row.parent_id !== collectionId) {
        throw new Error('Not a live row of this database')
      }
      const label = typeof name === 'string' && name.trim()
      if (!label) throw new Error('Option label must be nonempty')
      const options = property.options ?? []
      let option = options.find(item => item.value.trim().toLowerCase() === label.toLowerCase())
      const operations: Operation[] = []
      if (!option) {
        const next = appendDatabaseOption(property, label)
        option = next.options!.at(-1)!
        operations.push({ table: 'collection', id: collectionId, path: ['schema', propertyId], command: 'set', args: next })
      }
      const previous = row.properties[propertyId]
      let value: unknown = option.value
      if (property.type === 'multi_select') {
        if (previous != null && !Array.isArray(previous)) throw new Error('Invalid stored multi-select value')
        const selected: unknown[] = previous ?? []
        if (selected.includes(option.value)) value = previous
        else value = [...selected, option.value]
      }
      if (value !== previous) operations.push({
        table: 'block', id: rowId, path: ['properties', propertyId], command: 'set', args: value
      })
      if (operations.length) this.tx.commit({ author: 'user', operations })
    })
  }

  updateDatabaseOption(collectionId: string, propertyId: string, optionId: string, edit: DatabaseOptionEdit): void {
    this.tx.runGrouped('user', 'Edit database option', () => {
      const property = this.getChoiceProperty(collectionId, propertyId)
      const next = editOptionSchema(property, optionId, edit)
      if (next === property) return
      const operations: Operation[] = [{
        table: 'collection', id: collectionId, path: ['schema', propertyId], command: 'set', args: next
      }]
      const oldLabel = property.options!.find(option => option.id === optionId)!.value
      const newLabel = next.options?.find(option => option.id === optionId)?.value ?? null
      if (oldLabel !== newLabel) {
        if (property.options!.filter(option => option.value === oldLabel).length > 1) {
          throw new Error('Ambiguous stored option label')
        }
        for (const row of this.tx.getCollectionRows(collectionId, true, true)) {
          const previous = row.properties[propertyId]
          const value = replaceOptionValue(previous, oldLabel, newLabel)
          if (value !== previous) operations.push({
            table: 'block', id: row.id, path: ['properties', propertyId], command: 'set', args: value
          })
        }
        const views = this.db.all<{ id: string }>('SELECT id FROM collection_views WHERE collection_id = ?', collectionId)
        for (const { id } of views) {
          const view = this.tx.getRecord<CollectionViewRecord>('collection_view', id)!
          const filter = view.query.filter
          if (filter) {
            const updated = editOptionFilter(filter, propertyId, oldLabel, newLabel)
            if (updated !== filter) operations.push({
              table: 'collection_view', id, path: ['query', 'filter'], command: 'set', args: updated
            })
          }
          const colors = readDatabaseColorRules(view.format.conditional_colors)
          if (colors.some(rule => rule.property === propertyId && rule.mode === 'fixed' && rule.value === oldLabel)) {
            const nextColors = colors.flatMap(rule => rule.property !== propertyId || rule.mode !== 'fixed' || rule.value !== oldLabel
              ? [rule] : newLabel === null ? [] : [{ ...rule, value: newLabel }])
            operations.push({ table: 'collection_view', id, path: ['format', 'conditional_colors'], command: 'set', args: nextColors })
          }
        }
      }
      this.tx.commit({ author: 'user', operations })
    })
  }

  private placeDatabaseProperty(
    collection: CollectionRecord, propertyId: string, { viewId, anchorId, side }: DatabasePropertyPlacement,
    inheritAppearance = false
  ): Operation {
    const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
    if (!view?.alive || view.type !== 'table' || view.collection_id !== collection.id) {
      throw new Error('Table view unavailable')
    }
    if (side !== 'before' && side !== 'after') throw new Error('Invalid column placement')
    const existing = new Map<string, NonNullable<CollectionViewRecord['format']['properties']>[number]>()
    for (const column of view.format.properties ?? []) {
      if (Object.hasOwn(collection.schema, column.property) && !existing.has(column.property)) {
        existing.set(column.property, column)
      }
    }
    const anchor = Object.hasOwn(collection.schema, anchorId) && collection.schema[anchorId]
    if (!anchor || (anchor.type !== 'title' && existing.get(anchorId)?.visible === false)) {
      throw new Error('Anchor column unavailable')
    }
    // Match the table's title-first fallback for properties absent from its saved layout.
    const schema = Object.values(collection.schema)
    const title = schema.find(property => property.type === 'title')
    if (title && !existing.has(title.id)) existing.set(title.id, { property: title.id, visible: true })
    for (const property of schema) {
      if (!existing.has(property.id)) existing.set(property.id, { property: property.id, visible: !property.relation?.sub_item_role })
    }
    const next = [...existing.values()]
    const index = next.findIndex(column => column.property === anchorId)
    const appearance = inheritAppearance ? next[index] : undefined
    next.splice(index + Number(side === 'after'), 0, { ...appearance, property: propertyId, visible: true })
    return { table: 'collection_view', id: viewId, path: ['format', 'properties'], command: 'set', args: next }
  }

  addDatabaseProperty(
    collectionId: string,
    property: PropertySchema,
    author: TransactionAuthor = 'user',
    placement?: DatabasePropertyPlacement
  ): CollectionRecord {
    const label = `Add property "${property.name}"`
    const save = () => {
      const operations: Operation[] = [{
        table: 'collection', id: collectionId, path: ['schema', property.id], command: 'set', args: property
      }]
      if (placement) {
        const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
        if (!collection?.alive) throw new Error('Database unavailable')
        if (Object.hasOwn(collection.schema, property.id)) throw new Error('Property already exists')
        operations.push(this.placeDatabaseProperty(collection, property.id, placement))
      }
      this.tx.commit({ author, label, operations })
      return this.tx.getRecord<CollectionRecord>('collection', collectionId)!
    }
    return placement ? this.tx.runCommand(author, label, save) : save()
  }

  renameDatabaseProperty(collectionId: string, propertyId: string, name: string, expectedName: string): void {
    this.tx.runGrouped('user', 'Rename database property', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      const property = collection?.alive && Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      const nextName = typeof name === 'string' ? name.trim() : ''
      if (!collection || !property) throw new Error('Database property unavailable')
      if (!nextName) throw new Error('Enter a property name')
      if (property.name !== expectedName) throw new Error('Property name changed. Reopen the column menu to try again.')
      if (property.name === nextName) return
      const schema = { ...collection.schema, [propertyId]: { ...property, name: nextName } }
      const operations: Operation[] = [{
        table: 'collection', id: collectionId, path: ['schema', propertyId, 'name'], command: 'set', args: nextName
      }]
      const collections = Object.fromEntries(this.listCollections().map(source => [source.id, source]))
      const incoming = new Map<string, Set<string>>()
      for (const source of Object.values(collections)) {
        for (const prop of collectionRelations(source)) {
          const target = prop.relation!.collection_id
          if (!incoming.has(target)) incoming.set(target, new Set())
          incoming.get(target)!.add(source.id)
        }
      }
      const affected = new Set([collectionId])
      for (const sourceId of affected) {
        for (const dependent of incoming.get(sourceId) ?? []) affected.add(dependent)
        const source = collections[sourceId]
        for (const formula of Object.values(source.schema)) {
          const expression = formula.type === 'formula' ? formula.formula?.expression : undefined
          if (!expression) continue
          const updated = rewriteFormulaPropertyReferences(expression, source, collection, schema, collections)
          if (updated !== expression) operations.push({
            table: 'collection', id: sourceId, path: ['schema', formula.id, 'formula', 'expression'], command: 'set', args: updated
          })
        }
      }
      this.tx.commit({ author: 'user', operations })
    })
  }

  createDatabaseFormula(collectionId: string, property: PropertySchema, placement?: DatabasePropertyPlacement): CollectionRecord {
    return this.tx.runCommand('user', 'Create formula', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      const expression = property.formula?.expression
      if (!collection?.alive || property.type !== 'formula' || typeof expression !== 'string') {
        throw new Error('Formula configuration required')
      }
      if (Object.hasOwn(collection.schema, property.id)) throw new Error('Property already exists')
      const schema = { ...collection.schema, [property.id]: property }
      const problem = validateFormula(expression, schema, property.id, this.relatedCollectionSchemas({ ...collection, schema }))
      if (problem) throw new Error(problem.message)
      return this.addDatabaseProperty(collectionId, property, 'user', placement)
    })
  }

  updateDatabaseFormula(collectionId: string, propertyId: string, expression: string, expected: string): void {
    this.tx.runGrouped('user', 'Update formula', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      const property = collection?.alive && Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      if (!collection || !property || property.type !== 'formula' || typeof expression !== 'string') {
        throw new Error('Formula unavailable')
      }
      const previous = property.formula?.expression ?? ''
      if (previous !== expected) throw new Error('Formula changed. Reopen the editor to try again.')
      if (expression === previous) return
      const problem = validateFormula(expression, collection.schema, propertyId, this.relatedCollectionSchemas(collection))
      if (problem) throw new Error(problem.message)
      this.tx.commit({
        author: 'user',
        operations: [{
          table: 'collection', id: collectionId, path: ['schema', propertyId, 'formula'], command: 'set', args: { expression }
        }]
      })
    })
  }

  private databaseButtonCollection(collectionId: string): CollectionRecord {
    const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
    const owner = collection?.alive && this.getBlock(collection.parent_id)
    if (!collection || !owner || owner.format.collection_id !== collection.id ||
        owner.format.page_locked || !this.tx.visibleOwningPageId(owner)) {
      throw new Error('Database is unavailable or locked')
    }
    return collection
  }

  setDatabaseButton(collectionId: string, propertyId: string, config: DatabaseButtonConfig, expected?: DatabaseButtonConfig): void {
    this.tx.runCommand('user', 'Configure database button', () => {
      const collection = this.databaseButtonCollection(collectionId)
      const property = Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      if (!property || property.type !== 'button') throw new Error('Button unavailable')
      if (!isDeepStrictEqual(property.button, expected)) throw new Error('Button changed. Reopen settings to edit it.')
      const next = normalizeDatabaseButton(config, collection, id => this.databaseButtonCollection(id))
      if (isDeepStrictEqual(property.button, next)) return
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection', id: collectionId, path: ['schema', propertyId, 'button'], command: 'set', args: next }]
      })
    })
  }

  runDatabaseButton(collectionId: string, rowId: string, propertyId: string, expected: DatabaseButtonConfig, confirmed = false): string | undefined {
    return this.tx.runCommand('user', 'Run database button', () => {
      const collection = this.databaseButtonCollection(collectionId)
      const row = this.editableSelectionPage(rowId)
      if (row.type !== 'page' || row.parent_table !== 'collection' || row.parent_id !== collectionId ||
          collection.template_pages.includes(rowId)) throw new Error('Record unavailable')
      const property = Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      if (!property || property.type !== 'button' || !property.button) throw new Error('Button is unconfigured')
      if (!isDeepStrictEqual(property.button, expected)) throw new Error('Button changed. Try again with the updated button.')
      const config = normalizeDatabaseButton(property.button, collection, id => this.databaseButtonCollection(id))
      if (config.confirmation && confirmed !== true) throw new Error('Confirm before running this button')
      const today = localToday()
      let openRow: string | undefined
      for (const action of config.actions) {
        const target = action.type === 'edit' ? collectionId : action.collectionId
        const id = action.type === 'edit' ? rowId : this.createDatabaseRow(target).id
        this.updateDatabaseRowProperties(target, action.values.map(assignment => ({
          rowId: id,
          propertyId: assignment.propertyId,
          value: assignment.mode === 'today' ? { start: today } : assignment.value
        })))
        if (action.type === 'create' && action.open) openRow = id
      }
      return openRow
    })
  }

  createDatabaseRollup(collectionId: string, property: PropertySchema, placement?: DatabasePropertyPlacement): CollectionRecord {
    return this.tx.runCommand('user', 'Create rollup', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive || property.type !== 'rollup' || !property.rollup) throw new Error('Rollup configuration required')
      if (Object.hasOwn(collection.schema, property.id)) throw new Error('Property already exists')
      this.validateRollupConfiguration(collection, property.rollup)
      return this.addDatabaseProperty(collectionId, property, 'user', placement)
    })
  }

  private validateRollupConfiguration(collection: CollectionRecord, configuration: RollupConfiguration): void {
    const relationId = configuration?.relation_property_id
    const relation = typeof relationId === 'string' && Object.hasOwn(collection.schema, relationId) ? collection.schema[relationId] : undefined
    if (relation?.type !== 'relation' || !relation.relation) throw new Error('Choose an available relation')
    const target = this.tx.getRecord<CollectionRecord>('collection', relation.relation.collection_id)
    const field = target?.alive && Object.hasOwn(target.schema, configuration.target_property_id) && target.schema[configuration.target_property_id]
    if (!field || !canRollupTarget(field.type)) throw new Error('Choose an available target property')
    const aggregation = configuration.aggregation === 'count_unique' ? 'count_unique_values' : configuration.aggregation
    if (!getRollupAggregationOptions(field.type).some(option => option.id === aggregation)) {
      throw new Error('This calculation is unavailable for the selected property')
    }
  }

  updateDatabaseRollup(collectionId: string, propertyId: string, configuration: RollupConfiguration, expected?: RollupConfiguration): void {
    this.tx.runGrouped('user', 'Update rollup', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      const property = collection?.alive && Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      if (!collection || !property || property.type !== 'rollup') throw new Error('Rollup unavailable')
      if (!isDeepStrictEqual(property.rollup, expected)) throw new Error('Rollup settings changed. Reopen the editor to try again.')
      this.validateRollupConfiguration(collection, configuration)
      if (isDeepStrictEqual(property.rollup, configuration)) return
      this.tx.commit({
        author: 'user',
        operations: [{
          table: 'collection', id: collectionId, path: ['schema', propertyId, 'rollup'], command: 'set', args: configuration
        }]
      })
    })
  }

  updateRecordPropertyLayout(collectionId: string, edit: RecordPropertyLayoutEdit): CollectionRecord {
    return this.tx.runCommand('user', 'Update record property layout', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error('Database unavailable')
      const layout = getRecordPropertyLayout(collection)
      const index = layout.findIndex(entry => entry.propertyId === edit.propertyId)
      if (index < 0) throw new Error('Database property unavailable')
      if (edit.kind === 'visibility') {
        if (!isRecordPropertyVisibility(edit.visibility)) throw new Error('Invalid visibility')
        if (layout[index].visibility === edit.visibility) return collection
        layout[index].visibility = edit.visibility
      } else if (edit.kind === 'pin') {
        if (typeof edit.pinned !== 'boolean') throw new Error('Invalid pinned value')
        if ((layout[index].pinned === true) === edit.pinned) return collection
        if (edit.pinned) {
          if (layout.filter(entry => entry.pinned).length >= MAX_PINNED_RECORD_PROPERTIES) {
            throw new Error(`At most ${MAX_PINNED_RECORD_PROPERTIES} record properties can be pinned`)
          }
          layout[index].pinned = true
        } else {
          delete layout[index].pinned
        }
      } else if (edit.kind === 'move') {
        if (edit.side !== 'before' && edit.side !== 'after') throw new Error('Invalid move side')
        const target = layout.findIndex(entry => entry.propertyId === edit.targetId)
        if (target < 0) throw new Error('Target property unavailable')
        if (target === index) return collection
        const destination = target + Number(edit.side === 'after') - Number(index < target)
        if (destination === index) return collection
        const [entry] = layout.splice(index, 1)
        layout.splice(destination, 0, entry)
      } else {
        throw new Error('Invalid record property layout edit')
      }
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection', id: collectionId, path: ['format', 'record_property_layout'], command: 'set', args: layout }]
      })
      return this.tx.getRecord<CollectionRecord>('collection', collectionId)!
    })
  }

  setDatabaseViewPeekMode(viewId: string, mode: DatabasePeekMode): void {
    if (mode !== 'side' && mode !== 'center' && mode !== 'full') throw new Error('Invalid record opening mode')
    this.tx.runCommand('user', 'Change record opening mode', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || !collection?.alive) throw new Error('Database view unavailable')
      if (view.format.peek_mode === mode) return
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection_view', id: viewId, path: ['format', 'peek_mode'], command: 'set', args: mode }]
      })
    })
  }

  updateTimelineLayout(viewId: string, edit: TimelineLayoutEdit): void {
    this.tx.runGrouped('user', 'Change timeline layout', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || !collection?.alive || view.type !== 'timeline') throw new Error('Timeline view unavailable')
      let patch: Partial<CollectionViewRecord['format']>
      if (edit?.kind === 'scale') {
        if (!TIMELINE_SCALES.includes(edit.scale)) throw new Error('Invalid timeline scale')
        if ((view.format.timeline_scale ?? 'day') === edit.scale) return
        patch = { timeline_scale: edit.scale }
      } else if (edit?.kind === 'task_list') {
        if (typeof edit.shown !== 'boolean') throw new Error('Invalid timeline task list setting')
        if ((view.format.timeline_show_task_list !== false) === edit.shown) return
        patch = { timeline_show_task_list: edit.shown }
      } else throw new Error('Invalid timeline layout edit')
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection_view', id: viewId, path: ['format'], command: 'update', args: patch }]
      })
    })
  }

  updateCalendarLayout(viewId: string, edit: CalendarLayoutEdit): void {
    this.tx.runGrouped('user', 'Change calendar layout', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || !collection?.alive || view.type !== 'calendar') throw new Error('Calendar view unavailable')
      let patch: Partial<CollectionViewRecord['format']>
      if (edit?.kind === 'mode') {
        if (edit.mode !== 'month' && edit.mode !== 'week') throw new Error('Invalid calendar mode')
        if ((view.format.calendar_mode ?? 'month') === edit.mode) return
        patch = { calendar_mode: edit.mode }
      } else if (edit?.kind === 'week_start') {
        if (edit.day !== null && edit.day !== 0 && edit.day !== 1) throw new Error('Invalid first day of the week')
        if (view.format.calendar_week_start === (edit.day ?? undefined)) return
        if (edit.day === null) {
          this.tx.commit({ author: 'user', operations: [
            { table: 'collection_view', id: viewId, path: ['format', 'calendar_week_start'], command: 'delete' }
          ] })
          return
        }
        patch = { calendar_week_start: edit.day }
      } else throw new Error('Invalid calendar layout edit')
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection_view', id: viewId, path: ['format'], command: 'update', args: patch }]
      })
    })
  }

  updateGalleryLayout(viewId: string, edit: GalleryLayoutEdit): void {
    this.tx.runGrouped('user', 'Change gallery layout', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || !collection?.alive || view.type !== 'gallery') throw new Error('Gallery view unavailable')
      let patch: Partial<CollectionViewRecord['format']>
      if (edit?.kind === 'preview') {
        const source = getGalleryPreviewSource(edit.source, collection.schema)
        if (source !== edit.source) throw new Error('Invalid gallery preview')
        if (getGalleryPreviewSource(view.format.cover_source, collection.schema) === source) return
        patch = { cover_source: source }
      } else if (edit?.kind === 'size') {
        if (edit.size !== 'small' && edit.size !== 'medium' && edit.size !== 'large') throw new Error('Invalid card size')
        if ((view.format.card_size ?? 'medium') === edit.size) return
        patch = { card_size: edit.size }
      } else if (edit?.kind === 'fit') {
        if (typeof edit.fit !== 'boolean') throw new Error('Invalid image fit')
        if (Boolean(view.format.fit_image) === edit.fit) return
        patch = { fit_image: edit.fit }
      } else throw new Error('Invalid gallery layout edit')
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection_view', id: viewId, path: ['format'], command: 'update', args: patch }]
      })
    })
  }

  updateDatabaseViewPropertyLayout(viewId: string, edit: ViewPropertyEdit): void {
    this.tx.runGrouped('user', 'Change property display', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || !collection?.alive || !supportsViewPropertyLayout(view.type)) throw new Error('View unavailable')
      if (!edit || typeof edit.propertyId !== 'string' || !Object.hasOwn(collection.schema, edit.propertyId)) {
        throw new Error('Property unavailable')
      }
      const layout = getViewPropertyLayout(collection.schema, view)
      const from = layout.findIndex(entry => entry.property === edit.propertyId)
      const entry = layout[from]
      const table = view.type === 'table'
      const title = collection.schema[entry.property].type === 'title'
      switch (edit.kind) {
        case 'visibility':
          if (typeof edit.visible !== 'boolean' || (title && view.type !== 'gallery' && !edit.visible)) {
            throw new Error('Invalid property visibility')
          }
          if (entry.visible === edit.visible) return
          entry.visible = edit.visible
          break
        case 'move': {
          const target = layout.findIndex(column => column.property === edit.targetId)
          if (target === -1 || (!table && (title || collection.schema[edit.targetId].type === 'title')) ||
              (edit.side !== undefined && edit.side !== 'before' && edit.side !== 'after')) {
            throw new Error('Invalid property placement')
          }
          if (from === target) return
          const destination = edit.side === undefined ? target :
            target + Number(edit.side === 'after') - Number(from < target)
          if (from === destination) return
          layout.splice(from, 1)
          layout.splice(destination, 0, entry)
          break
        }
        case 'width':
          if (!table || !Number.isFinite(edit.width)) throw new Error('Invalid column width')
          if (entry.width === edit.width) return
          entry.width = Math.round(Math.min(900, Math.max(64, edit.width)))
          break
        case 'wrap':
          if (!table || typeof edit.wrap !== 'boolean') throw new Error('Invalid column wrapping')
          if (Boolean(entry.wrap) === edit.wrap) return
          entry.wrap = edit.wrap
          break
        default:
          throw new Error('Invalid property layout edit')
      }
      this.tx.commit({
        author: 'user',
        operations: [{
          table: 'collection_view', id: view.id, path: ['format'], command: 'update',
          args: table ? { properties: layout } : { properties: layout, card_properties_customized: true }
        }]
      })
    })
  }

  setTableFrozenColumn(viewId: string, propertyId: string | null): void {
    const label = propertyId === null ? 'Unfreeze table columns' : 'Freeze table columns'
    this.tx.runCommand('user', label, () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || view.type !== 'table') throw new Error('Table view unavailable')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      if (propertyId !== null) {
        const property = Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
        if (!property || (property.type !== 'title' && view.format.properties?.find(column =>
          column.property === propertyId)?.visible === false)) throw new Error('Column unavailable')
      }
      if ((view.format.frozen_through ?? null) === propertyId) return
      this.tx.commit({
        author: 'user',
        operations: [{
          table: 'collection_view', id: viewId, path: ['format', 'frozen_through'],
          ...(propertyId === null ? { command: 'delete' } : { command: 'set', args: propertyId })
        }]
      })
    })
  }

  duplicateDatabaseProperty(
    collectionId: string, propertyId: string, viewId?: string, author: TransactionAuthor = 'user'
  ): PropertySchema {
    return this.tx.runCommand(author, 'Duplicate database property', () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      const source = collection?.alive && Object.hasOwn(collection.schema, propertyId) && collection.schema[propertyId]
      if (!collection || !source) throw new Error('Database property unavailable')
      if (!canDuplicateDatabaseProperty(source)) throw new Error('This property type cannot be duplicated')

      const names = new Set(Object.values(collection.schema).map(property => property.name.trim().toLowerCase()))
      const baseName = source.name.trim() + ' copy'
      let name = baseName
      for (let i = 2; names.has(name.toLowerCase()); i++) name = baseName + ' ' + i
      const property = { ...source, id: `prop_${randomUUID()}`, name }
      const optionIds = new Map<string, string>()
      if (source.options) {
        property.options = source.options.map(option => {
          const id = randomUUID()
          optionIds.set(option.id, id)
          return { ...option, id }
        })
      }
      if (source.groups) {
        property.groups = source.groups.map(group => ({
          ...group, id: randomUUID(), optionIds: group.optionIds.flatMap(id => optionIds.get(id) ?? [])
        }))
      }
      if (source.type === 'relation' && source.relation) {
        // The new column points at the same database with its own values. The original owns its reverse link.
        property.relation = { collection_id: source.relation.collection_id, dual_property: false }
      }

      const operations: Operation[] = [{
        table: 'collection', id: collectionId, path: ['schema', property.id], command: 'set', args: property
      }]
      if (viewId !== undefined) {
        operations.push(this.placeDatabaseProperty(collection, property.id, {
          viewId, anchorId: propertyId, side: 'after'
        }, true))
      }
      if (!['formula', 'rollup', 'created_time', 'last_edited_time'].includes(source.type)) {
        for (const row of this.tx.getCollectionRows(collectionId, true, true)) {
          if (Object.hasOwn(row.properties, propertyId)) operations.push({
            table: 'block', id: row.id, path: ['properties', property.id], command: 'set', args: row.properties[propertyId]
          })
        }
      }
      this.tx.commit({ author, operations })
      return property
    })
  }

  deleteDatabaseProperty(
    collectionId: string,
    propertyId: string,
    author: TransactionAuthor = 'user'
  ): CollectionRecord {
    if (propertyId === 'title') throw new Error('Cannot delete title property')
    return this.tx.runCommand(author, `Delete property "${propertyId}"`, () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive || !Object.hasOwn(collection.schema, propertyId)) throw new Error('Database property unavailable')
      if (collection.schema[propertyId].relation?.sub_item_role) throw new Error('This property belongs to the task hierarchy')
      if (collection.schema[propertyId].relation?.dependency_role) throw new Error('This property belongs to task dependencies')
      const operations: Operation[] = []
      const removedProperties = new Map<string, Set<string>>()
      const remove = (ownerId: string, id: string) => {
        const removed = removedProperties.get(ownerId) ?? new Set<string>()
        removed.add(id)
        removedProperties.set(ownerId, removed)
        operations.push({ table: 'collection', id: ownerId, path: ['schema', id], command: 'delete' })
        const views = this.db.all<{ id: string }>('SELECT id FROM collection_views WHERE collection_id = ?', ownerId)
        for (const view of views) {
          const { query, format } = this.tx.getRecord<CollectionViewRecord>('collection_view', view.id)!
          if (format.frozen_through === id) {
            operations.push({ table: 'collection_view', id: view.id, path: ['format', 'frozen_through'], command: 'delete' })
          }
          if (query.group_by?.property === id) {
            operations.push({ table: 'collection_view', id: view.id, path: ['query', 'group_by'], command: 'delete' })
            for (const key of ['board_group_order', 'board_hidden_groups'] as const) {
              if (format[key]) operations.push({ table: 'collection_view', id: view.id, path: ['format', key], command: 'delete' })
            }
          }
          if (query.sub_group_by?.property === id) {
            operations.push({ table: 'collection_view', id: view.id, path: ['query', 'sub_group_by'], command: 'delete' })
          }
          if (query.aggregations && Object.hasOwn(query.aggregations, id)) {
            operations.push({ table: 'collection_view', id: view.id, path: ['query', 'aggregations', id], command: 'delete' })
          }
        }
      }
      remove(collectionId, propertyId)
      const relation = collection.schema[propertyId].relation
      if (relation?.dual_property && relation.synced_property_id) {
        const target = this.tx.getRecord<CollectionRecord>('collection', relation.collection_id)
        const mirror = target?.schema[relation.synced_property_id]?.relation
        if (target && mirror?.collection_id === collectionId && mirror.synced_property_id === propertyId &&
            (target.id !== collectionId || relation.synced_property_id !== propertyId)) {
          remove(target.id, relation.synced_property_id)
        }
      }
      for (const [ownerId, removed] of removedProperties) {
        const layout = this.tx.getRecord<CollectionRecord>('collection', ownerId)?.format.record_property_layout
        const views = this.db.all<{ id: string }>('SELECT id FROM collection_views WHERE collection_id = ?', ownerId)
        for (const { id } of views) {
          const colors = readDatabaseColorRules(this.tx.getRecord<CollectionViewRecord>('collection_view', id)?.format.conditional_colors)
          const next = colors.filter(rule => !removed.has(rule.property))
          if (next.length !== colors.length) operations.push({ table: 'collection_view', id,
            path: ['format', 'conditional_colors'], command: 'set', args: next })
        }
        if (!Array.isArray(layout)) continue
        const next = layout.filter(entry => !entry || typeof entry !== 'object' || !removed.has(entry.propertyId))
        if (next.length !== layout.length) operations.push({ table: 'collection', id: ownerId,
          path: ['format', 'record_property_layout'], command: 'set', args: next })
      }
      this.tx.commit({ author, operations })
      return this.tx.getRecord<CollectionRecord>('collection', collectionId)!
    })
  }

  private ensureCollectionDateProperty(
    collection: CollectionRecord, author: TransactionAuthor, ...preferredIds: (string | undefined)[]
  ): PropertySchema {
    const date = datePropertyForView(collection.schema, ...preferredIds)
    if (!Object.hasOwn(collection.schema, date.id)) this.addDatabaseProperty(collection.id, date, author)
    return date
  }

  private ensureCollectionBoardProperty(collection: CollectionRecord, author: TransactionAuthor, preferredId?: string): PropertySchema {
    const property = boardPropertyForView(collection.schema, preferredId)
    if (!Object.hasOwn(collection.schema, property.id)) this.addDatabaseProperty(collection.id, property, author)
    return property
  }

  createDatabaseView(
    collectionId: string,
    viewBlockId: string,
    name: string,
    type: ViewType,
    author: TransactionAuthor = 'user'
  ): CollectionViewRecord {
    const viewName = name.trim() || type.charAt(0).toUpperCase() + type.slice(1)
    const label = `Add ${type} view "${viewName}"`
    return this.tx.runCommand(author, label, () => {
      const collection = this.tx.getRecord<CollectionRecord>('collection', collectionId)
      if (!collection?.alive) throw new Error(`Collection not found: ${collectionId}`)

      const parent = this.getBlock(viewBlockId)
      if (!parent?.alive || parent.format.collection_id !== collectionId) throw new Error('Invalid database view block')
      const date = type === 'calendar' || type === 'timeline' ? this.ensureCollectionDateProperty(collection, author) : undefined
      const boardProperty = type === 'board' ? this.ensureCollectionBoardProperty(collection, author) : undefined
      const viewId = randomUUID()
      const now = Date.now()
      const propertyIds = new Set([...Object.keys(collection.schema), ...(date ? [date.id] : []), ...(boardProperty ? [boardProperty.id] : [])])

      const view: CollectionViewRecord = {
        id: viewId,
        collection_id: collectionId,
        name: viewName,
        type,
        query: {
          ...(boardProperty && { group_by: { property: boardProperty.id } }),
          aggregations: { title: 'count_all' }
        },
        format: {
          ...(date && { date_property: date.id }),
          ...(type === 'form' && { database_form: defaultDatabaseForm(collection.schema) }),
          properties: [...propertyIds].map((propId) => ({
            property: propId,
            visible: true,
            width: propId === 'title' ? 240 : 140
          }))
        },
        alive: true,
        version: 1,
        created_time: now,
        last_edited_time: now
      }

      this.tx.commit({
        author,
        label,
        operations: [
          { table: 'collection_view', id: viewId, path: [], command: 'set', args: view },
          {
            table: 'block',
            id: viewBlockId,
            path: ['format', 'view_ids'],
            command: 'listAfter',
            args: { id: viewId }
          }
        ]
      })

      return this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    })
  }

  private ownedDatabaseView(viewBlockId: string, viewId: string) {
    const block = this.getBlock(viewBlockId)
    const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
    if (!block?.alive || (block.type !== 'collection_view' && block.type !== 'collection_view_page') ||
        !view?.alive || block.format.collection_id !== view.collection_id || !block.format.view_ids?.includes(viewId)) {
      throw new Error('View unavailable in this database')
    }
    const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
    if (!collection?.alive) throw new Error('Database unavailable')
    return { view, viewIds: block.format.view_ids }
  }

  moveDatabaseView(viewBlockId: string, viewId: string, targetId: string, side: 'before' | 'after'): void {
    if (side !== 'before' && side !== 'after') throw new Error('Invalid view tab placement')
    this.tx.runCommand('user', 'Change database view order', () => {
      const { viewIds } = this.ownedDatabaseView(viewBlockId, viewId)
      this.ownedDatabaseView(viewBlockId, targetId)
      const distance = viewIds.indexOf(targetId) - viewIds.indexOf(viewId)
      if (distance === 0 || distance === (side === 'before' ? 1 : -1)) return
      this.tx.commit({
        author: 'user',
        operations: [{
          table: 'block', id: viewBlockId, path: ['format', 'view_ids'],
          ...(side === 'before'
            ? { command: 'listBefore', args: { id: viewId, before: targetId } }
            : { command: 'listAfter', args: { id: viewId, after: targetId } })
        }]
      })
    })
  }

  duplicateDatabaseView(viewBlockId: string, viewId: string, author: TransactionAuthor = 'user'): CollectionViewRecord {
    return this.tx.runCommand(author, 'Duplicate database view', () => {
      const { view, viewIds } = this.ownedDatabaseView(viewBlockId, viewId)
      const names = new Set(viewIds.flatMap(id => {
        const sibling = this.tx.getRecord<CollectionViewRecord>('collection_view', id)
        return sibling?.alive && sibling.collection_id === view.collection_id ? [sibling.name.trim().toLowerCase()] : []
      }))
      const base = view.name.trim() + ' copy'
      let name = base
      for (let i = 2; names.has(name.toLowerCase()); i++) name = base + ' ' + i
      const id = randomUUID()
      const now = Date.now()
      const duplicate: CollectionViewRecord = {
        ...view, id, name, format: { ...view.format }, version: 1, created_time: now, last_edited_time: now
      }
      delete duplicate.format.sidebar_pin
      this.tx.commit({
        author,
        operations: [
          { table: 'collection_view', id, path: [], command: 'set', args: duplicate },
          { table: 'block', id: viewBlockId, path: ['format', 'view_ids'], command: 'listAfter', args: { id, after: viewId } }
        ]
      })
      return this.tx.getRecord<CollectionViewRecord>('collection_view', id)!
    })
  }

  ensureDatabaseViewDateProperty(viewId: string, chosenPropertyId?: string): CollectionViewRecord {
    return this.tx.runCommand('user', 'Configure view date property', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || (view.type !== 'calendar' && view.type !== 'timeline')) {
        throw new Error('Expected a live calendar or timeline view')
      }
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      if (chosenPropertyId !== undefined && (!Object.hasOwn(collection.schema, chosenPropertyId) ||
          collection.schema[chosenPropertyId].type !== 'date')) {
        throw new Error('Selected date property is no longer available in this database')
      }
      const date = this.ensureCollectionDateProperty(collection, 'user', chosenPropertyId, view.format.date_property)
      if (view.format.date_property === date.id) return view
      this.tx.commit({
        author: 'user',
        operations: [{ table: 'collection_view', id: viewId, path: ['format', 'date_property'], command: 'set', args: date.id }]
      })
      return this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    })
  }

  updateTableGrouping(viewId: string, patch: TableGroupingPatch): CollectionViewRecord {
    return this.tx.runCommand('user', 'Update view grouping', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || (view.type !== 'table' && view.type !== 'list')) throw new Error('Expected a live table or list view')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      const current = view.query.group_by
      let next: TableGrouping | undefined
      if (patch.property !== null) {
        const property = patch.property ?? current?.property
        if (property === undefined || !Object.hasOwn(collection.schema, property) ||
            !canGroupTableBy(collection.schema[property].type)) throw new Error('Unsupported grouping property')
        next = current?.property === property ? { ...current } : { property }
        if (patch.hide_empty !== undefined) {
          if (typeof patch.hide_empty !== 'boolean') throw new Error('Invalid hide_empty value')
          next.hide_empty = patch.hide_empty
        }
        if (patch.sort !== undefined) {
          if (!['default', 'ascending', 'descending'].includes(patch.sort)) throw new Error('Invalid grouping sort')
          next.sort = patch.sort
        }
        if (patch.collapse !== undefined) {
          const { key, collapsed } = patch.collapse
          if (typeof key !== 'string' || typeof collapsed !== 'boolean') throw new Error('Invalid collapse setting')
          const keys = new Set(next.collapsed)
          if (collapsed) keys.add(key)
          else keys.delete(key)
          if (keys.size || next.collapsed) next.collapsed = [...keys]
        }
      }
      if (isDeepStrictEqual(current, next)) return view
      this.tx.commit({ author: 'user', operations: [{
        table: 'collection_view', id: viewId, path: ['query', 'group_by'],
        ...(next ? { command: 'set', args: next } : { command: 'delete' })
      }] })
      return this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    })
  }

  updateBoardSettings(viewId: string, edit: BoardSettingsEdit): CollectionViewRecord {
    return this.tx.runCommand('user', 'Update board settings', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || view.type !== 'board') throw new Error('Expected a live board view')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      if (!edit || typeof edit !== 'object') throw new Error('Invalid board settings')

      const current = view.query.group_by
      const property = getBoardGroupingProperty(collection.schema, current?.property)
      let grouping = current
      const currentSubgroup = view.query.sub_group_by
      let subGrouping = currentSubgroup
      const format = { ...view.format }
      if (edit.kind === 'property') {
        const selected = typeof edit.propertyId === 'string' && Object.hasOwn(collection.schema, edit.propertyId)
          ? collection.schema[edit.propertyId] : undefined
        if (!selected || !canGroupBoardBy(selected)) throw new Error('Unsupported board grouping property')
        if (current?.property !== selected.id) {
          grouping = { property: selected.id }
          if (current?.property === property?.id && current?.hide_empty !== undefined) grouping.hide_empty = current.hide_empty
          delete format.board_group_order
          delete format.board_hidden_groups
          if (subGrouping?.property === selected.id) subGrouping = undefined
        }
      } else if (edit.kind === 'subgroup') {
        if (edit.propertyId === null) subGrouping = undefined
        else {
          const selected = getBoardSubgroupProperty(collection.schema, edit.propertyId, property?.id)
          if (!selected) throw new Error('Unsupported board sub-grouping property')
          if (subGrouping?.property !== selected.id) {
            subGrouping = { property: selected.id, ...(currentSubgroup?.hide_empty && { hide_empty: true }) }
          }
        }
      } else if (edit.kind === 'subgroup_hide_empty' || edit.kind === 'subgroup_collapse') {
        const selected = getBoardSubgroupProperty(collection.schema, subGrouping?.property, property?.id)
        if (!subGrouping || !selected || selected.id !== edit.propertyId) throw new Error('Board sub-grouping changed. Try again.')
        if (edit.kind === 'subgroup_hide_empty') {
          if (typeof edit.hidden !== 'boolean') throw new Error('Invalid board sub-group visibility')
          if (Boolean(subGrouping.hide_empty) !== edit.hidden) subGrouping = { ...subGrouping, hide_empty: edit.hidden }
        } else {
          const groups = getBoardGroups(selected)
          if (typeof edit.collapsed !== 'boolean' || !groups.some(group => group.id === edit.groupId)) {
            throw new Error('Invalid board sub-group')
          }
          const currentCollapsed = new Set(subGrouping.collapsed)
          if (currentCollapsed.has(edit.groupId) !== edit.collapsed) {
            if (edit.collapsed) currentCollapsed.add(edit.groupId)
            else currentCollapsed.delete(edit.groupId)
            subGrouping = { ...subGrouping, collapsed: groups.filter(group => currentCollapsed.has(group.id)).map(group => group.id) }
          }
        }
      } else if (edit.kind === 'color') {
        if (typeof edit.enabled !== 'boolean') throw new Error('Invalid board color setting')
        if (edit.enabled !== (format.board_color_columns !== false)) format.board_color_columns = edit.enabled
      } else if (edit.kind === 'size') {
        if (edit.size !== 'small' && edit.size !== 'medium' && edit.size !== 'large') throw new Error('Invalid card size')
        if (edit.size !== (format.card_size ?? 'medium')) format.card_size = edit.size
      } else {
        if (!property || property.id !== edit.propertyId) throw new Error('Board grouping changed. Try again.')
        const currentGrouping = current?.property === property.id ? current : undefined
        if (!currentGrouping) {
          delete format.board_group_order
          delete format.board_hidden_groups
        }
        const groups = getBoardGroups(property)
        if (edit.kind === 'hide_empty') {
          if (typeof edit.hidden !== 'boolean') throw new Error('Invalid board visibility setting')
          if (edit.hidden !== Boolean(currentGrouping?.hide_empty)) grouping = { ...currentGrouping, property: property.id, hide_empty: edit.hidden }
        } else if (edit.kind === 'visibility') {
          if (!groups.some(group => group.id === edit.groupId) || typeof edit.hidden !== 'boolean') throw new Error('Invalid board group')
          const existing = new Set(currentGrouping ? format.board_hidden_groups : undefined)
          if (existing.has(edit.groupId) === edit.hidden) return view
          if (edit.hidden) existing.add(edit.groupId)
          else existing.delete(edit.groupId)
          format.board_hidden_groups = groups.filter(group => existing.has(group.id)).map(group => group.id)
          grouping = currentGrouping ?? { property: property.id }
        } else if (edit.kind === 'move') {
          if (edit.side !== 'before' && edit.side !== 'after') throw new Error('Invalid board column position')
          const order = applyTableOrder(groups, currentGrouping ? format.board_group_order : undefined).map(group => group.id)
          const from = order.indexOf(edit.groupId)
          const target = order.indexOf(edit.targetId)
          if (from === -1 || target === -1) throw new Error('Invalid board group')
          if (from === target) return view
          const next = order.filter(id => id !== edit.groupId)
          next.splice(next.indexOf(edit.targetId) + Number(edit.side === 'after'), 0, edit.groupId)
          if (isDeepStrictEqual(next, order)) return view
          format.board_group_order = next
          grouping = currentGrouping ?? { property: property.id }
        } else throw new Error('Invalid board settings')
      }

      const operations: Operation[] = []
      if (!isDeepStrictEqual(format, view.format)) operations.push({
        table: 'collection_view', id: viewId, path: ['format'], command: 'set', args: format
      })
      if (grouping && !isDeepStrictEqual(grouping, current)) operations.push({
        table: 'collection_view', id: viewId, path: ['query', 'group_by'], command: 'set', args: grouping
      })
      if (!isDeepStrictEqual(subGrouping, currentSubgroup)) operations.push({
        table: 'collection_view', id: viewId, path: ['query', 'sub_group_by'],
        ...(subGrouping ? { command: 'set', args: subGrouping } : { command: 'delete' })
      })
      if (!operations.length) return view
      this.tx.commit({ author: 'user', operations })
      return this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    })
  }

  updateDatabaseViewAggregation(viewId: string, propertyId: string, aggregation: string, expected: string): void {
    this.tx.runCommand('user', 'Update column calculation', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive) throw new Error('Database view unavailable')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive || !Object.hasOwn(collection.schema, propertyId)) throw new Error('Database property unavailable')
      const configured = view.query.aggregations
      const current = configured && Object.hasOwn(configured, propertyId) ? configured[propertyId] || 'none' : 'none'
      if (current !== expected) throw new Error('Column calculation changed. Refresh the view before editing again.')
      if (current === aggregation) return
      if (!getColumnAggregationOptions(collection.schema[propertyId].type).some(option => option.id === aggregation)) {
        throw new Error('Unsupported calculation for this property type')
      }
      this.tx.commit({ author: 'user', operations: [{
        table: 'collection_view', id: viewId, path: ['query', 'aggregations', propertyId],
        ...(aggregation === 'none' ? { command: 'delete' } : { command: 'set', args: aggregation })
      }] })
    })
  }

  updateDatabaseViewSorts(viewId: string, sorts: SortRule[], expected: SortRule[]): void {
    this.tx.runCommand('user', 'Update database view sorts', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive) throw new Error('Database view unavailable')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      const current = view.query.sorts ?? []
      if (!Array.isArray(expected) || !isDeepStrictEqual(current, expected)) {
        throw new Error('Sort order changed. Refresh the view before editing again.')
      }
      if (!Array.isArray(sorts)) throw new Error('Expected an array of sort rules')
      if (isDeepStrictEqual(current, sorts)) return
      const historical = [...current]
      const seen = new Set<string>()
      const changed = new Set<string>()
      for (const rule of sorts) {
        const index = historical.findIndex(old => isDeepStrictEqual(old, rule))
        if (index >= 0) historical.splice(index, 1)
        else {
          if (!rule || typeof rule.property !== 'string' || !Object.hasOwn(collection.schema, rule.property) ||
              !['ascending', 'descending'].includes(rule.direction) ||
              Object.keys(rule).some(key => key !== 'property' && key !== 'direction')) {
            throw new Error('Invalid database sort rule')
          }
          changed.add(rule.property)
        }
        if (rule && seen.has(rule.property) && changed.has(rule.property)) throw new Error('Duplicate sort property')
        if (rule) seen.add(rule.property)
      }
      this.tx.commit({
        author: 'user', operations: [{ table: 'collection_view', id: viewId, path: ['query', 'sorts'], command: 'set', args: sorts }]
      })
    })
  }

  updateDatabaseViewFilter(viewId: string, filter: FilterGroup | null, expected: FilterGroup | null): void {
    this.tx.runCommand('user', 'Update database view filter', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive) throw new Error('Database view unavailable')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      // Compare the JSON shape SQLite stores (e.g. a valueless rule can omit value).
      const current = view.query.filter ?? null
      if (expected === undefined || !isDeepStrictEqual(current, JSON.parse(JSON.stringify(expected)))) {
        throw new Error('Filter changed. Refresh the view filter before editing again.')
      }
      if (filter !== null && (typeof filter !== 'object' || Array.isArray(filter))) throw new Error('Expected a filter group or null')
      const next: FilterGroup | null = JSON.parse(JSON.stringify(filter))
      if (isDeepStrictEqual(current, next)) return
      if (next !== null) validateViewFilter(next, current, collection.schema, (targetCollection, id) => {
        const row = this.getBlock(id)
        return Boolean(row?.alive && row.parent_table === 'collection' && row.parent_id === targetCollection)
      })
      this.tx.commit({
        author: 'user', operations: [{
          table: 'collection_view', id: viewId, path: ['query', 'filter'],
          ...(next === null ? { command: 'delete' } : { command: 'set', args: next })
        }]
      })
    })
  }

  updateDatabaseViewColors(viewId: string, rules: DatabaseColorRule[], expected: DatabaseColorRule[]): void {
    this.tx.runCommand('user', 'Update conditional colors', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || !supportsConditionalColors(view.type)) throw new Error('Conditional color is unavailable for this view')
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      const current = readDatabaseColorRules(view.format.conditional_colors)
      if (!Array.isArray(expected) || !isDeepStrictEqual(current, JSON.parse(JSON.stringify(expected)))) {
        throw new Error('Color rules changed. Reopen the settings to continue.')
      }
      if (!Array.isArray(rules)) throw new Error('Expected a list of color rules')
      const next = readDatabaseColorRules(JSON.parse(JSON.stringify(rules)))
      if (next.length !== rules.length || new Set(next.map(rule => rule.id)).size !== next.length) throw new Error('Invalid color rules')
      if (isDeepStrictEqual(current, next)) return
      for (const rule of next) {
        const previous = current.find(item => item.id === rule.id)
        if (isDeepStrictEqual(previous, rule)) continue
        if (view.type !== 'table' && rule.target === 'property') throw new Error('Choose an entire record as the color target')
        const property = Object.hasOwn(collection.schema, rule.property) ? collection.schema[rule.property] : undefined
        if (!property || property.type === 'button' || property.type === 'files') throw new Error('Choose a supported property')
        if (rule.mode === 'option') {
          if (!canUseOptionColors(property)) throw new Error('Choose a property with colored options')
          continue
        }
        validateViewFilter({ operator: 'and', filters: [rule] },
          previous?.mode === 'fixed' ? { operator: 'and', filters: [previous] } : null,
          collection.schema, (targetCollection, id) => {
            const row = this.getBlock(id)
            return Boolean(row?.alive && row.parent_table === 'collection' && row.parent_id === targetCollection)
          })
      }
      this.tx.commit({ author: 'user', operations: [{
        table: 'collection_view', id: viewId, path: ['format', 'conditional_colors'], command: 'set', args: next
      }] })
    })
  }

  private liveDatabaseForm(viewId: string, expected: DatabaseFormSettings) {
    const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
    if (!view?.alive || view.type !== 'form') throw new Error('This form is unavailable')
    const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
    const owner = collection?.alive ? this.getBlock(collection.parent_id) : undefined
    if (!collection || !owner || !this.tx.visibleOwningPageId(owner)) {
      throw new Error('This form is unavailable')
    }
    const settings = readDatabaseForm(collection.schema, view.format.database_form)
    if (!expected || !isDeepStrictEqual(settings, JSON.parse(JSON.stringify(expected)))) {
      throw new Error('The form changed. Review the questions and try again.')
    }
    return { collection, settings }
  }

  updateDatabaseForm(
    viewId: string, definition: DatabaseFormSettings, expected: DatabaseFormSettings, additions: DatabaseFormPropertyInput[] = []
  ): void {
    this.tx.runCommand('user', 'Update database form', () => {
      const { collection, settings } = this.liveDatabaseForm(viewId, expected)
      if (!Array.isArray(additions)) throw new Error('Expected a list of new properties')
      const schema = { ...collection.schema }
      const operations: Operation[] = []
      for (const addition of additions) {
        const { id, name, type, options } = addition
        if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ||
            Object.hasOwn(schema, id) || typeof name !== 'string' || !name.trim() || !FORM_QUESTION_TYPES.includes(type)) {
          throw new Error('Invalid new form property')
        }
        if (!definition?.questions?.some(question => question?.propertyId === id)) throw new Error('Use each new property in the form')
        const property: PropertySchema = { id, name: name.trim(), type }
        if (type === 'select' || type === 'multi_select') {
          if (!Array.isArray(options) || !options.length || !options.every(option => typeof option === 'string' && option.trim())) {
            throw new Error(`Add choices for ${property.name}`)
          }
          const names = [...new Set(options.map(option => option.trim()))]
          property.options = names.map(value => ({ id: randomUUID(), value, color: 'gray' }))
        }
        schema[id] = property
        operations.push({ table: 'collection', id: collection.id, path: ['schema', id], command: 'set', args: property })
      }
      const next = JSON.parse(JSON.stringify(validateDatabaseForm(definition, schema))) as DatabaseFormSettings
      if (!operations.length && isDeepStrictEqual(next, settings)) return
      operations.push({ table: 'collection_view', id: viewId, path: ['format', 'database_form'], command: 'set', args: next })
      this.tx.commit({ author: 'user', operations })
    })
  }

  submitDatabaseForm(
    viewId: string, answers: Record<string, unknown>, expected: DatabaseFormSettings,
    attachments: Record<string, DatabaseAttachmentInput[]> = {}
  ): BlockRecord {
    return this.tx.runCommand('user', 'Submit database form', () => {
      const { collection, settings } = this.liveDatabaseForm(viewId, expected)
      if (!settings.questions.length || !answers || typeof answers !== 'object' || Array.isArray(answers)) {
        throw new Error('This form has no available questions')
      }
      const questionIds = new Set(settings.questions.map(question => question.propertyId))
      if (Object.keys(answers).some(id => !questionIds.has(id))) throw new Error('A response contains an unavailable question')
      if (!attachments || typeof attachments !== 'object' || Array.isArray(attachments) ||
          Object.keys(attachments).some(id => !questionIds.has(id) || collection.schema[id].type !== 'files')) {
        throw new Error('A response contains an unavailable attachment question')
      }
      const values = settings.questions.flatMap(question => {
        const property = collection.schema[question.propertyId]
        const isFiles = property.type === 'files'
        const present = Object.hasOwn(isFiles ? attachments : answers, property.id)
        const value = !present ? undefined : isFiles ? this.storeDatabaseAttachments(attachments[property.id]) :
          normalizeBatchCell(property, answers[property.id])
        if (question.required && missingFormAnswer(property, value)) {
          throw new Error(`Answer required for ${question.label || property.name}`)
        }
        return present ? [{ propertyId: property.id, value }] : []
      })
      const row = this.createDatabaseRow(collection.id)
      this.updateDatabaseRowProperties(collection.id, values.map(value => ({ ...value, rowId: row.id })))
      return this.getBlock(row.id)!
    })
  }

  updateDatabaseView(
    viewId: string,
    patch: Partial<Pick<CollectionViewRecord, 'name' | 'type' | 'query' | 'format'>>,
    author: TransactionAuthor = 'user'
  ): CollectionViewRecord {
    const label = 'Update database view'
    const commit = (operations: Operation[]) => {
      this.tx.commit({ author, label, operations })
      return this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)!
    }
    const apply = () => commit([{ table: 'collection_view', id: viewId, path: [], command: 'update', args: patch }])
    const type = patch.type
    if (type === undefined) return apply()
    if (!['table', 'board', 'timeline', 'calendar', 'list', 'gallery', 'chart', 'form'].includes(type)) {
      throw new Error('Unsupported database view layout')
    }
    return this.tx.runCommand(author, label, () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive) throw new Error('View unavailable')
      if (view.type === type) return Object.keys(patch).length === 1 ? view : apply()
      const collection = this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!collection?.alive) throw new Error('Database unavailable')
      const format = { ...view.format, ...patch.format }
      const query = { ...(patch.query ?? view.query) }
      const grouped = view.type === 'table' || view.type === 'list' || view.type === 'board'
      if (grouped && (view.query.group_by || Object.hasOwn(format.layout_grouping ?? {}, view.type))) {
        format.layout_grouping = { ...format.layout_grouping, [view.type]: view.query.group_by ?? null }
      }

      const oldGrouping = query.group_by
      delete query.group_by
      if (type === 'board') {
        const saved = patch.query ? oldGrouping : format.layout_grouping?.board
        const property = this.ensureCollectionBoardProperty(collection, author, saved?.property ?? oldGrouping?.property)
        query.group_by = saved?.property === property.id ? saved : { property: property.id }
      } else if (type === 'table' || type === 'list') {
        const saved = patch.query ? oldGrouping : format.layout_grouping?.[type]
        if (saved && Object.hasOwn(collection.schema, saved.property) && canGroupTableBy(collection.schema[saved.property].type)) {
          query.group_by = saved
        }
      } else if (type === 'calendar' || type === 'timeline') {
        const date = this.ensureCollectionDateProperty(collection, author, patch.format?.date_property, view.format.date_property)
        format.date_property = date.id
      } else if (type === 'form' && !format.database_form) {
        format.database_form = defaultDatabaseForm(collection.schema)
      }
      const operations: Operation[] = []
      const set = (path: string[], value: unknown) => {
        operations.push({ table: 'collection_view', id: viewId, path,
          ...(value === undefined ? { command: 'delete' } : { command: 'set', args: value }) })
      }
      set(['type'], type)
      if (patch.name !== undefined && patch.name !== view.name) set(['name'], patch.name)
      if (patch.query) set(['query'], query)
      else if (!isDeepStrictEqual(query.group_by, view.query.group_by)) set(['query', 'group_by'], query.group_by)
      for (const [key, value] of Object.entries(format)) {
        if (!isDeepStrictEqual(value, view.format[key])) set(['format', key], value)
      }
      return commit(operations)
    })
  }

  updateChartLayout(viewId: string, edit: ChartLayoutEdit): void {
    this.tx.runCommand('user', 'Update chart settings', () => {
      const view = this.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      const collection = view && this.tx.getRecord<CollectionRecord>('collection', view.collection_id)
      if (!view?.alive || view.type !== 'chart' || !collection?.alive) throw new Error('Chart view unavailable')
      const findProperty = (id?: string) => id && Object.hasOwn(collection.schema, id) ? collection.schema[id] : undefined
      const changes: Record<string, unknown> = {}
      if (edit.kind === 'type' && CHART_KINDS.includes(edit.type)) changes.chart_kind = edit.type
      else if (edit.kind === 'group') {
        const property = findProperty(edit.propertyId ?? undefined)
        if (edit.propertyId !== null && (!property || !canGroupChartBy(property.type))) throw new Error('Choose a chart category property')
        changes.chart_group_by = edit.propertyId
        if (view.format.chart_group_by !== edit.propertyId) changes.chart_hidden_categories = []
        if (edit.propertyId !== null && view.format.chart_series_by === edit.propertyId) {
          changes.chart_series_by = null
          changes.chart_hidden_series = []
        }
      } else if (edit.kind === 'series') {
        const property = findProperty(edit.propertyId ?? undefined)
        if (edit.propertyId !== null && (!property || !canGroupChartBy(property.type) || edit.propertyId === view.format.chart_group_by)) {
          throw new Error('Choose a different chart series property')
        }
        changes.chart_series_by = edit.propertyId
        if (view.format.chart_series_by !== edit.propertyId) changes.chart_hidden_series = []
      } else if (edit.kind === 'bar_mode' && (edit.mode === 'grouped' || edit.mode === 'stacked')) {
        changes.chart_bar_mode = edit.mode
      } else if (edit.kind === 'metric' && CHART_METRICS.includes(edit.metric)) {
        if (edit.metric !== 'count') {
          const property = findProperty(edit.propertyId)
          if (!property || !canMeasureChart(property.type)) throw new Error('Choose a numeric chart property')
          changes.chart_metric_prop = property.id
        }
        changes.chart_metric_kind = edit.metric
      } else if (edit.kind === 'date_unit' && CHART_DATE_UNITS.includes(edit.unit)) {
        changes.chart_date_unit = edit.unit
        if (view.format.chart_date_unit !== edit.unit) {
          if (canUseChartDateUnit(findProperty(view.format.chart_group_by ?? undefined)?.type)) changes.chart_hidden_categories = []
          if (canUseChartDateUnit(findProperty(view.format.chart_series_by ?? undefined)?.type)) changes.chart_hidden_series = []
        }
      } else if (edit.kind === 'sort' && CHART_SORTS.includes(edit.sort)) changes.chart_sort = edit.sort
      else if (edit.kind === 'show_empty' && typeof edit.show === 'boolean') changes.chart_show_empty = edit.show
      else if ((edit.kind === 'category_visibility' || edit.kind === 'series_visibility') &&
          typeof edit.key === 'string' && edit.key && typeof edit.visible === 'boolean') {
        const key = edit.kind === 'series_visibility' ? 'chart_hidden_series' : 'chart_hidden_categories'
        const hidden = new Set(Array.isArray(view.format[key]) ? view.format[key] : [])
        if (edit.visible) hidden.delete(edit.key)
        else hidden.add(edit.key)
        changes[key] = [...hidden]
      } else throw new Error('Invalid chart setting')
      const operations: Operation[] = Object.entries(changes).flatMap(([key, value]) => isDeepStrictEqual(view.format[key], value) ? [] : [{
        table: 'collection_view', id: viewId, path: ['format', key], command: 'set', args: value
      }])
      if (operations.length) this.tx.commit({ author: 'user', operations })
    })
  }

  deleteDatabaseView(
    viewBlockId: string,
    viewId: string,
    author: TransactionAuthor = 'user'
  ): void {
    this.tx.runCommand(author, 'Delete database view', () => {
      const { view, viewIds } = this.ownedDatabaseView(viewBlockId, viewId)
      const hasSibling = viewIds.some(id => {
        if (id === viewId) return false
        const sibling = this.tx.getRecord<CollectionViewRecord>('collection_view', id)
        return sibling?.alive && sibling.collection_id === view.collection_id
      })
      if (!hasSibling) throw new Error('A database must keep at least one view')
      this.tx.commit({
        author,
        operations: [
          { table: 'collection_view', id: viewId, path: ['alive'], command: 'set', args: false },
          { table: 'block', id: viewBlockId, path: ['format', 'view_ids'], command: 'listRemove', args: { id: viewId } }
        ]
      })
    })
  }

  recordPageVisit(pageId: string): void {
    this.db.run(
      `INSERT OR REPLACE INTO page_visits(page_id, last_visited_time)
       SELECT id, ? FROM blocks WHERE id = ? AND alive = 1 AND type IN ('page', 'collection_view_page')`,
      Date.now(), pageId
    )
  }

  search(rawQuery: string, limit = 25, options: SearchOptions = {}): SearchHit[] {
    if (limit <= 0) return []
    const query = rawQuery.trim()
    const terms = searchTerms(query)
    const highlights = searchHighlights(terms)
    const hits = new Map<string, SearchHit>()
    const breadcrumbs = new Map<string, BreadcrumbItem[]>()
    const path = (pageId: string): BreadcrumbItem[] => {
      const existing = breadcrumbs.get(pageId)
      if (existing) return existing
      const crumbs = this.getBreadcrumbs(pageId)
      breadcrumbs.set(pageId, crumbs)
      return crumbs
    }
    const results = () => [...hits.values()].map(hit => ({ ...hit, pagePath: path(hit.pageId).slice(0, -1).map(crumb => crumb.title) }))
    const append = (id: string, pageId: string, snippet: string, visited?: number): void => {
      if (options.withinPageId && !path(pageId).some(crumb => crumb.id === options.withinPageId)) return
      this.appendSearchHit(hits, id, snippet, highlights, visited)
    }
    if (!query) {
      const recent = this.db.prepare(options.recentOnly
        ? 'SELECT page_id AS id, last_visited_time FROM page_visits ORDER BY last_visited_time DESC, rowid DESC'
        : `SELECT id FROM blocks WHERE alive = 1 AND type IN ('page', 'collection_view_page') ORDER BY last_edited_time DESC`)
      for (const row of recent.iterate()) {
        if (hits.size >= limit) break
        append(String(row.id), String(row.id), '', row.last_visited_time == null ? undefined : Number(row.last_visited_time))
      }
      return results()
    }
    if (!terms.length) return []

    const phrase = terms.map(term => term.text).join(' ')
    const phrasePattern = escapeSearchLike(phrase)
    const termPatterns = terms.map(term => '%' + escapeSearchLike(term.text) + '%')
    const needsSubstringFirst = terms.some(term => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(term.text))
    const requiredLiterals = terms.filter(term => term.quoted || /[^\p{L}\p{N}\s]/u.test(term.text))
      .map(term => new RegExp(searchTermPattern(term), 'iu'))
    const fts = terms.map(({ text, quoted }) => '"' + text.replaceAll('"', '""') + '"' + (quoted ? '' : '*')).join(' AND ')
    const collect = (field: 'title' | 'body', where: string, ...params: string[]): void => {
      const rows = this.db.prepare(`SELECT f.block_id, f.page_id, f.${field} AS matched_text
        FROM blocks_fts f JOIN blocks b ON b.id = f.block_id WHERE f.${field} <> '' AND (${where})
        ORDER BY CASE WHEN f.${field} = ? COLLATE NOCASE THEN 0
          WHEN f.${field} LIKE ? ESCAPE '!' THEN 1 WHEN f.${field} LIKE ? ESCAPE '!' THEN 2 ELSE 3 END,
          b.last_edited_time DESC, f.rowid DESC`)
      for (const row of rows.iterate(...params, phrase, phrasePattern + '%', '%' + phrasePattern + '%')) {
        if (hits.size >= limit) break
        const text = String(row.matched_text)
        if (requiredLiterals.every(pattern => pattern.test(text))) append(String(row.block_id), String(row.page_id), text)
      }
    }

    // Run title candidates first so a long list of body matches cannot hide a page name.
    const fields = options.titleOnly ? ['title'] as const : ['title', 'body'] as const
    for (const field of fields) {
      if (hits.size >= limit) break
      const collectSubstrings = () => collect(field, terms.map(() => `f.${field} LIKE ? ESCAPE '!'`).join(' AND '), ...termPatterns)
      if (needsSubstringFirst) collectSubstrings()
      if (hits.size < limit) collect(field, 'blocks_fts MATCH ?', `${field}:(${fts})`)
      if (!needsSubstringFirst && hits.size < limit) collectSubstrings()
    }
    return results()
  }

  private appendSearchHit(
    hits: Map<string, SearchHit>,
    blockId: string,
    snippetText: string,
    highlights?: RegExp,
    lastVisitedTime?: number
  ): void {
    if (hits.has(blockId)) return
    const block = this.getBlock(blockId)
    if (!block?.alive) return
    const pageId = this.tx.visibleOwningPageId(block)
    if (!pageId) return
    const page = pageId === block.id ? block : this.getBlock(pageId)
    if (!page) return

    const match = highlights ? snippetText.search(highlights) : 0
    let start = Math.max(0, match - 42)
    let end = Math.min(snippetText.length, start + 140)
    if (!validTextOffset(snippetText, start)) start--
    if (!validTextOffset(snippetText, end)) end++
    hits.set(blockId, {
      lastVisitedTime,
      blockId: block.id,
      pageId: page.id,
      pageTitle: richTextToPlainText(page.properties.title) || 'Untitled',
      pageIcon: page.format.page_icon,
      blockType: block.type,
      snippet: block.id === page.id ? '' : (start ? '…' : '') + snippetText.slice(start, end) + (end < snippetText.length ? '…' : ''),
      lastEditedTime: Math.max(block.last_edited_time, page.last_edited_time)
    })
  }

  putAsset(input: PutAssetInput): AssetRecord {
    return this.assets.putAsset(input)
  }

  replaceBlockAttachment(blockId: string, expectedSource: string, input: PutAssetInput): BlockRecord {
    return this.tx.runCommand('user', 'Replace attachment', () => {
      const block = this.getBlock(blockId)
      const pageId = block?.alive ? this.tx.visibleOwningPageId(block) : undefined
      if (!block || !pageId || this.getBlock(pageId)?.format.page_locked) throw new Error('此附件已不可编辑')
      const source = block.format.display_source || richTextToPlainText(block.properties.source)
      if (source !== expectedSource) throw new Error('附件已更改，请重新选择要替换的文件')
      const { filename, mimeType, data } = input
      if (!filename || !data.byteLength) throw new Error('请选择一个非空文件')
      const detect = { image: imageMimeType, audio: audioMimeType, pdf: pdfMimeType, video: videoMimeType }
      const title = richTextToPlainText(block.properties.title)
      const type = mediaBlockKind(block.type, title, source)
      if (!type) throw new Error('此区块不支持替换附件')
      const incomingType = type === 'file' ? mimeType : detect[type](filename, mimeType)
      if (!incomingType && type !== 'file') throw new Error('请选择与当前附件类型相同的文件')
      const asset = this.assets.putAsset({ filename, mimeType: incomingType || 'application/octet-stream', data })
      const nextSource = AssetStore.getProtocolUrl(asset.id)
      if (source === nextSource && title === filename) return block
      this.tx.commit({ author: 'user', operations: [
        ...(block.type === 'file' && type === 'image'
          ? [{ table: 'block', id: blockId, path: ['type'], command: 'set', args: 'image' } satisfies Operation]
          : []),
        { table: 'block', id: blockId, path: ['properties'], command: 'update',
          args: { source: plainTextToRichText(nextSource), title: plainTextToRichText(filename) } },
        { table: 'block', id: blockId, path: ['format', 'display_source'], command: 'set', args: nextSource }
      ] })
      return this.getBlock(blockId)!
    })
  }

  listWorkspaceFonts(): WorkspaceFont[] {
    const fonts = this.getKvState<WorkspaceFont[]>('workspace_fonts_v1')
    return Array.isArray(fonts) ? fonts : []
  }

  importWorkspaceFont(filename: string, data: Uint8Array): WorkspaceFont {
    if (typeof filename !== 'string' || !(data instanceof Uint8Array)) throw new Error('无效的字体文件')
    const mimeType = workspaceFontMimeType(filename, data)
    if (!mimeType) throw new Error('请选择有效的 TTF、OTF、WOFF 或 WOFF2 字体，大小不超过 64 MB')
    const name = filename.split(/[\\/]/).at(-1)!.replace(/\.[^.]+$/, '').trim().slice(0, 120)
    if (!name) throw new Error('字体文件需要有名称')
    return this.db.runInTransaction(() => {
      const asset = this.assets.putAsset({ filename: filename.split(/[\\/]/).at(-1)!, mimeType, data })
      const list = this.listWorkspaceFonts()
      const existing = list.find(font => font.assetId === asset.id)
      if (existing) return existing
      const font = { assetId: asset.id, name, mimeType }
      this.setKvState('workspace_fonts_v1', [...list, font])
      return font
    })
  }

  getAsset(id: string): AssetRecord | undefined {
    return this.assets.getAsset(id)
  }

  resolveAssetFilePath(id: string): { asset: AssetRecord; filePath: string } | undefined {
    return this.assets.resolveAssetFilePath(id)
  }

  getKvState<T>(key: string): T | undefined {
    const row = this.db.get<{ value: string }>('SELECT value FROM kv_state WHERE key = ?', key)
    if (!row) return undefined
    try {
      return JSON.parse(row.value) as T
    } catch {
      return undefined
    }
  }

  setKvState<T>(key: string, value: T): void {
    this.db.run(
      `INSERT INTO kv_state (key, value, updated_time)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_time = excluded.updated_time`,
      key,
      JSON.stringify(value),
      Date.now()
    )
  }

  close(): void {
    this.db.close()
  }

  private ensureDefaultWorkspace(): void {
    const spaces = this.getSpaces()
    if (spaces.length > 0) return

    const now = Date.now()
    const spaceId = randomUUID()
    const welcomePageId = randomUUID()
    const subPageId = randomUUID()
    const calloutId = randomUUID()
    const headingId = randomUUID()
    const todo1Id = randomUUID()
    const todo2Id = randomUUID()
    const todo3Id = randomUUID()
    const dividerId = randomUUID()
    const subPageBodyId = randomUUID()

    const space: SpaceRecord = {
      id: spaceId,
      name: 'Personal',
      pages: [welcomePageId],
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const welcomePage: BlockRecord = {
      id: welcomePageId,
      type: 'page',
      parent_id: spaceId,
      parent_table: 'space',
      content: [calloutId, headingId, todo1Id, todo2Id, todo3Id, dividerId, subPageId],
      properties: { title: plainTextToRichText('欢迎使用桃源 · Welcome to Topia') },
      format: {
        page_icon: '📓',
        is_favorite: true
      },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const callout: BlockRecord = {
      id: calloutId,
      type: 'callout',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [],
      properties: {
        title: plainTextToRichText(
          '欢迎使用 Topia（桃源）。页面、数据库和附件都保存在本地，可随时全文搜索或撤销编辑。'
        )
      },
      format: { page_icon: '⚡', block_color: 'gray_background' },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const heading: BlockRecord = {
      id: headingId,
      type: 'sub_header',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [],
      properties: { title: plainTextToRichText('M0 工程底座验收清单') },
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const todo1: BlockRecord = {
      id: todo1Id,
      type: 'to_do',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [],
      properties: {
        title: plainTextToRichText('跨平台 Electron 多标签窗口（Cmd/Ctrl+T 新建标签、Cmd/Ctrl+K 快速检索）'),
        checked: [['Yes']]
      },
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const todo2: BlockRecord = {
      id: todo2Id,
      type: 'to_do',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [],
      properties: {
        title: plainTextToRichText('Block Graph + Transaction 内核与本地去重附件存储（无大小限制）'),
        checked: [['Yes']]
      },
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const todo3: BlockRecord = {
      id: todo3Id,
      type: 'to_do',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [],
      properties: {
        title: plainTextToRichText('下一步 M1：路线 A 块级富文本编辑器、自由拖拽多列与同步块'),
        checked: [['No']]
      },
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const divider: BlockRecord = {
      id: dividerId,
      type: 'divider',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [],
      properties: {},
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const subPage: BlockRecord = {
      id: subPageId,
      type: 'page',
      parent_id: welcomePageId,
      parent_table: 'block',
      content: [subPageBodyId],
      properties: { title: plainTextToRichText('架构设计笔记') },
      format: { page_icon: '🧩' },
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    const subPageBody: BlockRecord = {
      id: subPageBodyId,
      type: 'text',
      parent_id: subPageId,
      parent_table: 'block',
      content: [],
      properties: {
        title: plainTextToRichText(
          '所有页面、段落、分栏、同步块与数据库行都以统一 Block UUID 存储在本地 workspace.sqlite 中，后续可直接挂载本地 MCP Server 供 Codex / AGY 协作。'
        )
      },
      format: {},
      alive: true,
      version: 1,
      created_time: now,
      last_edited_time: now
    }

    this.tx.commit({
      author: 'system',
      label: 'Initialize default workspace',
      recordUndo: false,
      operations: [
        { table: 'space', id: spaceId, path: [], command: 'set', args: space },
        { table: 'block', id: welcomePageId, path: [], command: 'set', args: welcomePage },
        { table: 'block', id: calloutId, path: [], command: 'set', args: callout },
        { table: 'block', id: headingId, path: [], command: 'set', args: heading },
        { table: 'block', id: todo1Id, path: [], command: 'set', args: todo1 },
        { table: 'block', id: todo2Id, path: [], command: 'set', args: todo2 },
        { table: 'block', id: todo3Id, path: [], command: 'set', args: todo3 },
        { table: 'block', id: dividerId, path: [], command: 'set', args: divider },
        { table: 'block', id: subPageId, path: [], command: 'set', args: subPage },
        { table: 'block', id: subPageBodyId, path: [], command: 'set', args: subPageBody }
      ]
    })
  }
}
