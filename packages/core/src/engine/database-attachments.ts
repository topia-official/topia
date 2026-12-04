import { externalLinkUrl } from '../media.js'

export function localAttachmentId(source: string): string | undefined {
  return /^(?:topia-asset|localnotion-asset):\/\/([0-9a-f-]+)$/i.exec(source)?.[1]?.toLowerCase()
}

export function externalAttachmentUrl(source: unknown): string | undefined {
  const href = externalLinkUrl(source)
  if (!href || !/^https?:/.test(href)) return
  const url = new URL(href)
  if (!url.username && !url.password) return href
}

export function readDatabaseAttachments(value: unknown): string[] {
  if (typeof value === 'string') return value ? [value] : []
  return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item !== '') : []
}

export function attachmentDisplayName(source: string): string {
  const href = externalAttachmentUrl(source)
  if (!href) return localAttachmentId(source) ? 'Attachment' : source
  const url = new URL(href)
  const last = url.pathname.split('/').filter(Boolean).at(-1)
  if (!last) return url.hostname
  try { return decodeURIComponent(last) } catch { return last }
}
