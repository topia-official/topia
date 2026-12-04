export const WORKSPACE_ASSET_SCHEMES = ['topia-asset', 'localnotion-asset'] as const

export function workspaceAssetUrl(assetId: string): string {
  return `${WORKSPACE_ASSET_SCHEMES[0]}://${encodeURIComponent(assetId)}`
}

export function isWorkspaceAssetUrl(source: string): boolean {
  return WORKSPACE_ASSET_SCHEMES.some(scheme => source.toLowerCase().startsWith(scheme + '://'))
}

export function parseWorkspaceAssetUrl(source: string): string | undefined {
  if (!isWorkspaceAssetUrl(source)) return
  try {
    const url = new URL(source)
    return decodeURIComponent(url.hostname || url.pathname.replace(/^\/+/, '')) || undefined
  } catch {
    return undefined
  }
}
