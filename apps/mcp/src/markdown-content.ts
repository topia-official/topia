import {
  externalLinkUrl, importPageBody, parseWorkspaceAssetUrl, parseWorkspaceLink, workspaceAssetUrl, workspaceLink,
  type ImportedLink, type TopiaEngine
} from '@topia/core'

function resolveMarkdownLink(engine: TopiaEngine, href: string): ImportedLink {
  const link = parseWorkspaceLink(href)
  if (link) {
    const target = engine.resolveWorkspaceLink(href)
    if (!target) return { kind: 'missing', value: href }
    if (link.blockId) return { kind: 'url', value: workspaceLink({ pageId: target.pageId, blockId: link.blockId }) }
    return { kind: 'page', value: target.pageId }
  }
  const assetId = parseWorkspaceAssetUrl(href)
  if (assetId) {
    const asset = engine.assets.getAsset(assetId)
    if (asset) return { kind: 'asset', value: workspaceAssetUrl(asset.id), mimeType: asset.mime_type, filename: asset.filename }
  }
  if (externalLinkUrl(href)) return { kind: 'url', value: href }
  return { kind: 'missing', value: href }
}

export function appendMarkdownBlocks(engine: TopiaEngine, pageId: string, markdown: string): { id: string }[] {
  return engine.tx.runCommand('mcp', 'Append Markdown blocks', () =>
    importPageBody(engine, pageId, markdown, href => resolveMarkdownLink(engine, href), { author: 'mcp' })
  )
}
