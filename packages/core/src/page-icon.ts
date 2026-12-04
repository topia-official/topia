import { createElement, type ReactNode } from 'react'
import glyphs from './lucide-glyphs.json' with { type: 'json' }

import { isWorkspaceAssetUrl } from './asset-url.js'

export const pageIconGlyphs: Readonly<Record<string, number>> = glyphs

export const pageIconColors = {
  default: 'currentColor',
  gray: 'light-dark(#6c747f, #a4adba)',
  brown: 'light-dark(#906842, #c7a17c)',
  orange: 'light-dark(#b95b20, #f39861)',
  yellow: 'light-dark(#936911, #e5b94f)',
  green: 'light-dark(#327445, #76c98c)',
  blue: 'light-dark(#2466ad, #82b9f4)',
  purple: 'light-dark(#7b4da3, #bf99e6)',
  pink: 'light-dark(#a14577, #e59bc4)',
  red: 'light-dark(#ac4a43, #f18a81)'
}

export type PageIconColor = keyof typeof pageIconColors

export function symbolPageIcon(name: string, color: PageIconColor = 'default') {
  return `lucide:${name}:${color}`
}

export function pageIconImageUrl(value: string): string | undefined {
  try {
    const url = new URL(value)
    if (url.username || url.password || !url.hostname) return
    if (['https:', 'http:'].includes(url.protocol) || isWorkspaceAssetUrl(url.href)) return url.href
  } catch {
    return
  }
}

export function describePageIcon(icon: string | undefined) {
  if (!icon) return
  if (icon.startsWith('lucide:')) {
    const [, name, color = 'default', extra] = icon.split(':')
    if (extra !== undefined || !Object.hasOwn(glyphs, name) || !Object.hasOwn(pageIconColors, color)) return
    return { kind: 'symbol', text: String.fromCodePoint(pageIconGlyphs[name]), color: pageIconColors[color as PageIconColor] } as const
  }
  const src = pageIconImageUrl(icon)
  return src ? { kind: 'image', src } as const : { kind: 'text', text: icon } as const
}

export function PageIcon({ value, fallback = null }: { value?: string; fallback?: ReactNode }) {
  const icon = describePageIcon(value)
  if (!icon) return fallback
  if (icon.kind === 'symbol') {
    return createElement('span', {
      'aria-hidden': true, className: 'ln-page-icon-symbol', style: { color: icon.color }
    }, icon.text)
  }
  if (icon.kind === 'image') {
    return createElement('img', {
      'aria-hidden': true, alt: '', src: icon.src, className: 'ln-page-icon-image',
      draggable: false, referrerPolicy: 'no-referrer'
    })
  }
  return icon.text
}
