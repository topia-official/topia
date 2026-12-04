export interface WorkspaceLink {
  pageId: string
  blockId?: string
}

export interface ResolvedWorkspaceLink extends WorkspaceLink {
  title: string
}

const id = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
export const WORKSPACE_LINK_SCHEMES = ['topia', 'localnotion'] as const
const link = new RegExp(`^(?:${WORKSPACE_LINK_SCHEMES.join('|')})://(${id})(?:#(${id}))?$`, 'i')

export function parseWorkspaceLink(value: unknown): WorkspaceLink | undefined {
  if (typeof value !== 'string') return
  const match = link.exec(value.trim())
  if (!match) return
  const pageId = match[1].toLowerCase()
  return match[2] ? { pageId, blockId: match[2].toLowerCase() } : { pageId }
}

export function workspaceLink({ pageId, blockId }: WorkspaceLink): string {
  return `topia://${pageId}${blockId ? '#' + blockId : ''}`
}

export function requestsNewTab(event: { metaKey: boolean; ctrlKey: boolean; button: number }): boolean {
  return event.metaKey || event.ctrlKey || event.button === 1
}
