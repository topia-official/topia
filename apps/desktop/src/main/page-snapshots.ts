import { createHash, randomUUID } from 'node:crypto'
import {
  plainTextToRichText,
  richTextToPlainText,
  type BlockFormat,
  type BlockProperties,
  type BlockRecord,
  type BlockType,
  type TopiaEngine
} from '@topia/core'
import type { PageSnapshotSummary } from '../shared/ipc'

interface SerializedBlockNode {
  type: BlockType
  properties: BlockProperties
  format: BlockFormat
  children: SerializedBlockNode[]
}

interface StoredPageSnapshot extends PageSnapshotSummary {
  contentHash: string
  blocks: SerializedBlockNode[]
}

const SNAPSHOT_KV_PREFIX = 'page_snapshots_v1:'
const AUTO_SNAPSHOT_INTERVAL_MS = 10 * 60 * 1000
const MAX_AUTO_SNAPSHOTS = 10
const PRESERVED_CHILD_TYPES = new Set<BlockType>(['page', 'collection_view_page', 'collection_view'])

function kvKey(pageId: string): string {
  return `${SNAPSHOT_KV_PREFIX}${pageId}`
}

function readStoredSnapshots(core: TopiaEngine, pageId: string): StoredPageSnapshot[] {
  const raw = core.getKvState<StoredPageSnapshot[]>(kvKey(pageId))
  return Array.isArray(raw) ? raw : []
}

function writeStoredSnapshots(core: TopiaEngine, pageId: string, snapshots: StoredPageSnapshot[]): void {
  core.setKvState(kvKey(pageId), snapshots)
}

function toSummary(snapshot: StoredPageSnapshot): PageSnapshotSummary {
  return {
    id: snapshot.id,
    pageId: snapshot.pageId,
    title: snapshot.title,
    label: snapshot.label,
    kind: snapshot.kind,
    createdAt: snapshot.createdAt,
    wordCount: snapshot.wordCount,
    blockCount: snapshot.blockCount,
    previewLines: snapshot.previewLines
  }
}

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  const cjk = (trimmed.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
  const latin = trimmed
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length
  return cjk + latin
}

function serializeSubtree(
  core: TopiaEngine,
  pageId: string
): {
  title: string
  blocks: SerializedBlockNode[]
  blockCount: number
  wordCount: number
  previewLines: string[]
  contentHash: string
} | null {
  const subtree = core.getBlockSubtree(pageId)
  if (!subtree) return null
  const root = subtree.root
  if (!root || !root.alive) return null

  const title = richTextToPlainText(root.properties.title) || 'Untitled'
  let blockCount = 0
  const textParts: string[] = [title]
  const previewLines: string[] = []
  const visited = new Set<string>([root.id])

  const walk = (id: string): SerializedBlockNode | null => {
    if (visited.has(id)) return null
    const block = subtree.blocks[id]
    if (!block || !block.alive || PRESERVED_CHILD_TYPES.has(block.type)) return null
    visited.add(id)
    blockCount += 1

    const lineText = richTextToPlainText(block.properties.title).trim()
    if (lineText) {
      textParts.push(lineText)
      if (previewLines.length < 8) {
        const prefix =
          block.type === 'to_do'
            ? richTextToPlainText(block.properties.checked) === 'Yes'
              ? '☑ '
              : '☐ '
            : block.type === 'bulleted_list'
              ? '• '
              : block.type === 'quote'
                ? '❝ '
                : ''
        previewLines.push(`${prefix}${lineText.slice(0, 140)}`)
      }
    }

    const children: SerializedBlockNode[] = []
    for (const childId of block.content) {
      const childNode = walk(childId)
      if (childNode) children.push(childNode)
    }

    return {
      type: block.type,
      properties: structuredClone(block.properties),
      format: structuredClone(block.format),
      children
    }
  }

  const blocks: SerializedBlockNode[] = []
  for (const childId of root.content) {
    const node = walk(childId)
    if (node) blocks.push(node)
  }

  const contentHash = createHash('sha256')
    .update(JSON.stringify({ title, blocks }))
    .digest('hex')
    .slice(0, 16)

  return {
    title,
    blocks,
    blockCount,
    wordCount: countWords(textParts.join(' ')),
    previewLines,
    contentHash
  }
}

function pruneSnapshots(snapshots: StoredPageSnapshot[]): StoredPageSnapshot[] {
  let autoKept = 0
  const result: StoredPageSnapshot[] = []
  for (const item of snapshots) {
    if (item.kind === 'auto') {
      if (autoKept >= MAX_AUTO_SNAPSHOTS) continue
      autoKept += 1
    }
    result.push(item)
  }
  return result
}

export function listPageSnapshots(core: TopiaEngine, pageId: string): PageSnapshotSummary[] {
  return readStoredSnapshots(core, pageId).map(toSummary)
}

export function createPageSnapshot(
  core: TopiaEngine,
  pageId: string,
  options: { kind: 'auto' | 'manual' | 'before-restore'; label?: string }
): PageSnapshotSummary {
  const serialized = serializeSubtree(core, pageId)
  if (!serialized) throw new Error('Page not found')

  const existing = readStoredSnapshots(core, pageId)
  const record: StoredPageSnapshot = {
    id: randomUUID(),
    pageId,
    title: serialized.title,
    label: options.label?.trim() || undefined,
    kind: options.kind,
    createdAt: Date.now(),
    wordCount: serialized.wordCount,
    blockCount: serialized.blockCount,
    previewLines: serialized.previewLines,
    contentHash: serialized.contentHash,
    blocks: serialized.blocks
  }

  const next = pruneSnapshots([record, ...existing])
  writeStoredSnapshots(core, pageId, next)
  return toSummary(record)
}

export function maybeAutoSnapshotPage(core: TopiaEngine, pageId: string): void {
  try {
    const serialized = serializeSubtree(core, pageId)
    if (!serialized) return
    const existing = readStoredSnapshots(core, pageId)
    const latest = existing[0]
    if (latest) {
      if (latest.contentHash === serialized.contentHash) return
      if (Date.now() - latest.createdAt < AUTO_SNAPSHOT_INTERVAL_MS) return
    }
    const record: StoredPageSnapshot = {
      id: randomUUID(),
      pageId,
      title: serialized.title,
      kind: 'auto',
      createdAt: Date.now(),
      wordCount: serialized.wordCount,
      blockCount: serialized.blockCount,
      previewLines: serialized.previewLines,
      contentHash: serialized.contentHash,
      blocks: serialized.blocks
    }
    writeStoredSnapshots(core, pageId, pruneSnapshots([record, ...existing]))
  } catch {
    // Auto-snapshot is best-effort and never blocks user edits
  }
}

export function deletePageSnapshot(core: TopiaEngine, pageId: string, snapshotId: string): void {
  const existing = readStoredSnapshots(core, pageId)
  writeStoredSnapshots(
    core,
    pageId,
    existing.filter((item) => item.id !== snapshotId)
  )
}

export function restorePageSnapshot(
  core: TopiaEngine,
  pageId: string,
  snapshotId: string
): PageSnapshotSummary {
  const existing = readStoredSnapshots(core, pageId)
  const target = existing.find((item) => item.id === snapshotId)
  if (!target) throw new Error('Snapshot not found')

  // Save a safety snapshot of the current page state before overwriting
  const currentSerialized = serializeSubtree(core, pageId)
  if (currentSerialized && currentSerialized.contentHash !== target.contentHash) {
    createPageSnapshot(core, pageId, { kind: 'before-restore' })
  }

  const subtree = core.getBlockSubtree(pageId)
  if (!subtree) throw new Error('Page not found')
  const root = subtree.root
  if (!root || !root.alive) throw new Error('Page not found')

  // Restore page title
  core.updateBlockProperties(pageId, { title: plainTextToRichText(target.title) })

  // Remove only non-subpage content blocks (preserve nested child pages & databases safely)
  const toTrash: string[] = []
  for (const childId of root.content) {
    const child: BlockRecord | undefined = subtree.blocks[childId]
    if (child && child.alive && !PRESERVED_CHILD_TYPES.has(child.type)) {
      toTrash.push(child.id)
    }
  }
  if (toTrash.length > 0) {
    core.batchTrashBlocks(toTrash)
  }

  const recreate = (parentId: string, nodes: SerializedBlockNode[]) => {
    for (const node of nodes) {
      const created = core.createBlock({
        parentId,
        type: node.type,
        properties: node.properties,
        format: node.format
      })
      if (node.children.length > 0) {
        recreate(created.id, node.children)
      }
    }
  }
  recreate(pageId, target.blocks)

  return toSummary(target)
}
