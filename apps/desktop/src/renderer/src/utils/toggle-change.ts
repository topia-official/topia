import { isToggleBlock, type BlockRecord, type BlockSubtree } from '@topia/core/shared'

export function applyToggleChange(subtree: BlockSubtree | null, block: BlockRecord): BlockSubtree | null {
  const previous = subtree?.blocks[block.id]
  if (!subtree || !previous || previous.version >= block.version) return subtree
  return { ...subtree, blocks: { ...subtree.blocks, [block.id]: block } }
}

export function applyBlockChange(subtree: BlockSubtree | null, block: BlockRecord): BlockSubtree | null {
  const previous = subtree?.blocks[block.id]
  if (!subtree || !previous || previous.version >= block.version) return subtree
  return { ...subtree, blocks: { ...subtree.blocks, [block.id]: block } }
}

/**
 * Reconcile an incoming full subtree against the currently mounted subtree:
 * 1. Preserves newer optimistic toggle records.
 * 2. Reuses exact JS object references for unchanged blocks (same version + alive + last_edited_time)
 *    so React.memo on BlockNode and SimpleTable skips re-rendering 1,000+ untouched blocks.
 */
export function keepNewerToggleRecords(incoming: BlockSubtree | null, current: BlockSubtree | null): BlockSubtree | null {
  if (!incoming || !current || incoming.root.id !== current.root.id) return incoming
  let blocks = incoming.blocks
  let reusedAny = false

  for (const [id, read] of Object.entries(incoming.blocks)) {
    const prev = current.blocks[id]
    if (!prev) continue
    if (isToggleBlock(prev.type) && prev.version > read.version) {
      if (!reusedAny) { blocks = { ...blocks }; reusedAny = true }
      blocks[id] = prev
      continue
    }
    if (
      prev.version === read.version &&
      prev.alive === read.alive &&
      prev.last_edited_time === read.last_edited_time &&
      prev.type === read.type
    ) {
      if (!reusedAny) { blocks = { ...blocks }; reusedAny = true }
      blocks[id] = prev
    }
  }

  const root = blocks[incoming.root.id] ?? incoming.root
  return reusedAny ? { ...incoming, root, blocks } : incoming
}
