import { richTextToPlainText, type BlockRecord, type MediaColumnLayout, type PdfDisplayMode, type RichText } from './types/block.js'

import { isWorkspaceAssetUrl } from './asset-url.js'

export const MAX_CLIPBOARD_IMAGE_PIXELS = 32 * 1024 * 1024
export const SVG_MIME_TYPE = 'image/svg+xml'
export const SVG_CONTENT_POLICY = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"

export const MEDIA_FILE_ACCEPT = {
  image: 'image/*,.svg,.heic,.heif',
  video: 'video/*,.mp4,.m4v,.mov,.webm,.ogv,.mkv,.avi',
  pdf: 'application/pdf,.pdf',
  audio: 'audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.oga,.opus'
} as const

const imageTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', bmp: 'image/bmp', svg: SVG_MIME_TYPE, ico: 'image/x-icon',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff'
}

export function imageMimeType(filename: string, mimeType?: string): string | undefined {
  const fromExtension = extensionMimeType(imageTypes, filename)
  if (fromExtension === SVG_MIME_TYPE || mimeType?.toLowerCase().split(';', 1)[0].trim() === SVG_MIME_TYPE) return SVG_MIME_TYPE
  if (mimeType?.startsWith('image/')) return mimeType
  return fromExtension
}

export function mediaBlockKind(type: BlockRecord['type'], title: string, source: string) {
  if (type !== 'file') {
    return type === 'image' || type === 'video' || type === 'audio' || type === 'pdf' ? type : undefined
  }
  if (pdfMimeType(title) || pdfMimeType(source)) return 'pdf'
  if (imageMimeType(title) === SVG_MIME_TYPE || imageMimeType(source) === SVG_MIME_TYPE) return 'image'
  if (audioMimeType(title) || audioMimeType(source)) return 'audio'
  if (videoMimeType(title) || videoMimeType(source)) return 'video'
  return 'file'
}

export function pdfBlockDisplay(block: Pick<BlockRecord, 'type' | 'format' | 'properties'>): PdfDisplayMode | undefined {
  const source = block.format.display_source || richTextToPlainText(block.properties.source)
  if (mediaBlockKind(block.type, richTextToPlainText(block.properties.title), source) !== 'pdf') return
  if (block.format.pdf_display === 'inline' || block.format.pdf_display === 'card') return block.format.pdf_display
  return isWorkspaceAssetUrl(source) ? 'inline' : 'card'
}

export function mediaColumnLayout(blocks: readonly BlockRecord[]): MediaColumnLayout | undefined {
  if (blocks.length < 2) return
  const kinds = blocks.map(block => mediaBlockKind(block.type, richTextToPlainText(block.properties.title),
    block.format.display_source || richTextToPlainText(block.properties.source)))
  if (!kinds.every(kind => kind === 'image' || kind === 'video')) return
  return kinds.includes('video') ? 'videos' : 'images'
}

const videoTypes: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo'
}

const audioTypes: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
  flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg'
}

function extensionOf(filename: string): string {
  return /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(filename)?.[1].toLowerCase() ?? ''
}

function extensionMimeType(types: Readonly<Record<string, string>>, filename: string): string | undefined {
  const extension = extensionOf(filename)
  return Object.hasOwn(types, extension) ? types[extension] : undefined
}

export function videoMimeType(filename: string, mimeType?: string): string | undefined {
  if (mimeType?.startsWith('video/')) return mimeType
  return extensionMimeType(videoTypes, filename)
}

export function audioMimeType(filename: string, mimeType?: string): string | undefined {
  return mimeType?.startsWith('audio/') ? mimeType : extensionMimeType(audioTypes, filename)
}

export function pdfMimeType(filename: string, mimeType?: string): string | undefined {
  if (mimeType === 'application/pdf' || extensionOf(filename) === 'pdf') return 'application/pdf'
}

export function externalLinkUrl(href: unknown): string | undefined {
  if (typeof href !== 'string' || /[\u0000-\u001f\u007f]/.test(href)) return
  try {
    const url = new URL(href)
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) return url.href
  } catch {
    return
  }
}

export function webBookmarkUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) return
  const text = value.trim()
  if (!/^https?:\/\/[^/\\?#]/i.test(text) || /[\s\\]/u.test(text)) return
  try {
    const url = new URL(text)
    if (url.hostname && !url.username && !url.password) return url.href
  } catch {}
}

export function bookmarkTitleUrl(title?: RichText): string | undefined {
  const segment = title?.[0]
  const mark = segment?.[1]?.[0]
  if (title?.length === 1 && segment?.[0] && segment[1]?.length === 1 && mark?.[0] === 'a') {
    return webBookmarkUrl(mark[1])
  }
}

export function bookmarkBlockUrl({ properties, format }: Pick<BlockRecord, 'properties' | 'format'>): string | undefined {
  return bookmarkTitleUrl(properties.title) ?? webBookmarkUrl(richTextToPlainText(properties.source) ||
    richTextToPlainText(properties.link) || format.display_source)
}
