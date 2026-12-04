import type {
  BlockProperties,
  BlockRecord,
  CollectionRecord,
  CollectionViewRecord,
  DatabaseCellChange,
  DatabaseButtonConfig,
  DatabaseColorRule,
  DatabaseAttachmentInfo,
  DatabaseFormSettings,
  DatabaseFormPropertyInput,
  DatabaseCellUpdateOptions,
  DatabaseBundle,
  DatabaseOptionEdit,
  DatabasePeekMode,
  DatabaseRowCreationOptions,
  DatabaseTemplateRepeat,
  DatabaseRowMovePreview,
  LinkedDatabaseSource,
  SubItemViewEdit,
  DependencyScheduling,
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
  PropertyConversionResult,
  PropertySchema,
  PropertyType,
  ViewType
} from '@topia/core/shared'

export interface DatabaseRecordSource {
  root: HTMLElement
  viewId: string
}

export interface DatabaseActions {
  listLinkedDatabaseSources: () => Promise<LinkedDatabaseSource[]>
  previewDatabaseRowMove: (sourceId: string, rowIds: string[], destinationId: string) => Promise<DatabaseRowMovePreview>
  moveDatabaseRows: (sourceId: string, rowIds: string[], destinationId: string, token: string) => Promise<void>
  getDatabaseBundle: (collectionId: string, viewIds?: string[], viewBlockId?: string) => Promise<DatabaseBundle | undefined>
  updateCollection: (
    collectionId: string,
    patch: Partial<Pick<CollectionRecord, 'name' | 'description' | 'icon' | 'schema'>>
  ) => Promise<CollectionRecord>
  createTemplate: (collectionId: string) => Promise<BlockRecord>
  duplicateTemplate: (collectionId: string, templateId: string) => Promise<BlockRecord>
  trashTemplate: (collectionId: string, templateId: string) => Promise<void>
  setTemplateRepeat: (collectionId: string, templateId: string, repeat: DatabaseTemplateRepeat | null) => Promise<void>
  setDatabaseDefaultTemplate: (collectionId: string, viewId: string | null, templateId?: string | null) => Promise<void>
  setDatabaseSubItems: (collectionId: string, enabled: boolean) => Promise<void>
  setDatabaseDependencies: (collectionId: string, enabled: boolean) => Promise<void>
  updateDatabaseDependencyScheduling: (collectionId: string, settings: DependencyScheduling) => Promise<void>
  updateDatabaseSubItemView: (viewId: string, edit: SubItemViewEdit) => Promise<CollectionViewRecord>
  createRowForView: (viewId: string, options?: DatabaseRowCreationOptions) => Promise<BlockRecord>
  updateRowProperties: (collectionId: string, changes: DatabaseCellChange[], createRowIds?: string[], options?: DatabaseCellUpdateOptions) => Promise<void>
  updateRowProperty: (rowBlockId: string, propertyId: string, value: unknown) => Promise<BlockRecord>
  setRelationLink: (rowId: string, propId: string, targetId: string, linked: boolean) => Promise<BlockRecord>
  renameProperty: (collectionId: string, propertyId: string, name: string, expectedName: string) => Promise<void>
  updateFormula: (collectionId: string, propertyId: string, expression: string, expected: string) => Promise<void>
  setDatabaseButton: (collectionId: string, propertyId: string, config: DatabaseButtonConfig, expected?: DatabaseButtonConfig) => Promise<void>
  runDatabaseButton: (collectionId: string, rowId: string, propertyId: string, expected: DatabaseButtonConfig, confirmed?: boolean) => Promise<string | undefined>
  updateRollup: (collectionId: string, propId: string, configuration: RollupConfiguration, expected?: RollupConfiguration) => Promise<void>
  duplicateRows: (collectionId: string, rowIds: string[], viewId?: string) => Promise<BlockRecord[]>
  moveTableRow: (viewId: string, rowId: string, targetId: string, side: 'before' | 'after') => Promise<void>
  moveGalleryCard: (viewId: string, rowId: string, targetId: string, side: 'before' | 'after') => Promise<void>
  getGalleryContentPreviews: (viewId: string, rowIds: string[]) => Promise<Record<string, GalleryContentPreview>>
  updateGalleryLayout: (viewId: string, edit: GalleryLayoutEdit) => Promise<void>
  updateCalendarLayout: (viewId: string, edit: CalendarLayoutEdit) => Promise<void>
  updateTimelineLayout: (viewId: string, edit: TimelineLayoutEdit) => Promise<void>
  updateChartLayout: (viewId: string, edit: ChartLayoutEdit) => Promise<void>
  moveBoardRow: (viewId: string, rowId: string, group: string | null, beforeId: string | null, expectedPropertyId?: string | null, sourceGroup?: string | null, subgroup?: BoardSubgroupMove) => Promise<void>
  deleteRows: (collectionId: string, rowIds: string[]) => Promise<void>
  deleteRow: (rowBlockId: string) => Promise<void>
  createAndSelectOption: (collectionId: string, propertyId: string, rowId: string, name: string) => Promise<void>
  createOption: (collectionId: string, propertyId: string, name: string) => Promise<void>
  updateOption: (collectionId: string, propertyId: string, optionId: string, edit: DatabaseOptionEdit) => Promise<void>
  addProperty: (collectionId: string, prop: PropertySchema, placement?: DatabasePropertyPlacement) => Promise<CollectionRecord>
  createRelationProperty?: (
    sourceCollectionId: string,
    targetCollectionId: string,
    name: string,
    dualProperty?: boolean,
    placement?: DatabasePropertyPlacement
  ) => Promise<CollectionRecord>
  listCollections?: () => Promise<CollectionRecord[]>
  previewPropertyConversion: (
    collectionId: string, propertyId: string, targetType: PropertyType
  ) => Promise<PropertyConversionResult>
  convertProperty: (
    collectionId: string, propertyId: string, targetType: PropertyType, allowLoss: boolean, expectedLossToken?: string
  ) => Promise<void>
  duplicateProperty: (collectionId: string, propertyId: string, viewId: string) => Promise<PropertySchema>
  deleteProperty: (collectionId: string, propertyId: string) => Promise<CollectionRecord>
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
    attachments?: Record<string, DatabaseAttachmentDraft[]>) => Promise<BlockRecord>
  attachmentActions: DatabaseAttachmentActions
  ensureDatabaseViewDateProperty: (viewId: string, chosenPropertyId?: string) => Promise<CollectionViewRecord>
  createView: (
    collectionId: string,
    viewBlockId: string,
    name: string,
    type: ViewType
  ) => Promise<CollectionViewRecord>
  updateView: (
    viewId: string,
    patch: Partial<Pick<CollectionViewRecord, 'name' | 'type' | 'query' | 'format'>>
  ) => Promise<CollectionViewRecord>
  moveView: (viewBlockId: string, viewId: string, targetId: string, side: 'before' | 'after') => Promise<void>
  duplicateView: (viewBlockId: string, viewId: string) => Promise<CollectionViewRecord>
  copyRecordLink?: (rowId: string) => Promise<void>
  toggleRecordFavorite?: (rowId: string) => Promise<BlockRecord>
  copyViewLink?: (viewBlockId: string, viewId: string) => Promise<void>
  setViewSidebarPin?: (viewBlockId: string, viewId: string, pinned: boolean) => Promise<void>
  deleteView: (viewBlockId: string, viewId: string) => Promise<void>
  onOpenRow: (rowId: string, mode: DatabasePeekMode, newTab?: boolean, source?: DatabaseRecordSource) => void
}

export type UpdateFormulaProperty = (propertyId: string, expression: string, expected: string) => Promise<void>

export type DatabaseAttachmentDraft = { source: string } | { file: File }

export interface DatabaseAttachmentActions {
  save: (rowId: string, propertyId: string, expected: string[], inputs: DatabaseAttachmentDraft[]) => Promise<string[]>
  open: (source: string) => Promise<boolean>
  download: (source: string) => Promise<boolean>
}

export interface PropertyRelationships {
  collections: Record<string, CollectionRecord>
  setLink: DatabaseActions['setRelationLink']
  updateRollup: (propertyId: string, configuration: RollupConfiguration, expected?: RollupConfiguration) => Promise<void>
  runButton?: (rowId: string, propertyId: string, expected: DatabaseButtonConfig, confirmed?: boolean) => Promise<void>
  attachments?: DatabaseAttachmentActions & { metadata?: Record<string, DatabaseAttachmentInfo> }
}
