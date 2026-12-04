import { HEADING_TYPES, blockTypeByDigit, toggleHeadingType, TOGGLE_HEADING_TYPES, type BlockType } from '@topia/core/shared'

export function isMacPlatform(): boolean {
  return /^Mac/i.test(globalThis.navigator?.platform ?? '')
}

export function blockTypeShortcut(event: KeyboardEvent): BlockType | undefined {
  if (event.repeat || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return
  // Modified digits can produce punctuation or other layout-specific characters.
  if (!/^Digit[0-9]$/.test(event.code)) return

  if (isMacPlatform()) {
    if (!event.metaKey || !event.altKey || event.ctrlKey || event.shiftKey) return
  } else {
    if (!event.ctrlKey || event.metaKey || event.shiftKey === event.altKey) return
    if (event.getModifierState('AltGraph')) return
  }
  return blockTypeByDigit[Number(event.code.slice(5))]
}

export function blockTypeShortcutLabel(type: string): string | undefined {
  const digit = blockTypeByDigit.findIndex(item => item === type)
  if (digit >= 0) return (isMacPlatform() ? '⌘⌥' : 'Ctrl+Shift+') + digit
}

// Only horizontal input spaces delimit a typed shortcut. A soft line break is content.
const numberedMarker = /^[1-9]\d{0,8}\.[ \u00a0\u3000]/

export const MARKDOWN_PREFIX_RULES = [
  ...HEADING_TYPES.map((type, index) => ({
    type, marker: '#'.repeat(index + 1), space: true,
    pattern: new RegExp('^' + '#'.repeat(index + 1) + '[ \\u00a0\\u3000]')
  })),
  { pattern: /^[-*+][ \u00a0\u3000]/, type: 'bulleted_list', marker: '-', space: true },
  { pattern: numberedMarker, type: 'numbered_list', marker: '1.', space: true },
  { pattern: /^\[[ \u00a0]?\][ \u00a0\u3000]/, type: 'to_do', marker: '[]', space: true },
  { pattern: /^>[ \u00a0\u3000]/, type: 'toggle', marker: '>', space: true },
  { pattern: /^["|][ \u00a0\u3000]/, type: 'quote', marker: '"', space: true },
  { pattern: /^---$/, type: 'divider', marker: '---', space: false },
  { pattern: /^```$/, type: 'code', marker: '```', space: false }
] satisfies {pattern: RegExp; type: BlockType; marker: string; space: boolean}[]

// Up to nine digits, a period, and a space.
export const MAX_BLOCK_PREFIX_LENGTH = Math.max(HEADING_TYPES.length + 3, 11)

export function blockPrefix(start: string, currentType: BlockType = 'text'): {type: BlockType; length: number; listFormat?: 'letters'} | undefined {
  const toggleHeading = toggleHeadingType(currentType)
  if (toggleHeading) {
    const marker = /^>[ \u00a0\u3000]/.exec(start)
    if (marker) return { type: toggleHeading, length: marker[0].length }
    return
  }
  if (currentType === 'toggle') {
    const heading = /^(#{1,4})[ \u00a0\u3000]/.exec(start)
    if (heading) return { type: TOGGLE_HEADING_TYPES[heading[1].length - 1], length: heading[0].length }
    return
  }
  if ((currentType === 'text' || currentType === 'bulleted_list' || currentType === 'numbered_list') &&
      /^[a-z]\.[ \u00a0\u3000]/.test(start)) return { type: 'numbered_list', length: 3, listFormat: 'letters' }
  if (currentType === 'bulleted_list') {
    const marker = numberedMarker.exec(start)
    if (marker) return { type: 'numbered_list', length: marker[0].length }
    return
  }
  if (currentType !== 'text') return
  const combined = /^(?:>[ \u00a0\u3000](#{1,4})[ \u00a0\u3000]|(#{1,4})[ \u00a0\u3000]>[ \u00a0\u3000])/.exec(start)
  if (combined) return { type: TOGGLE_HEADING_TYPES[(combined[1] ?? combined[2]).length - 1], length: combined[0].length }
  for (const rule of MARKDOWN_PREFIX_RULES) {
    const match = rule.pattern.exec(start)
    if (match) return { type: rule.type, length: match[0].length }
  }
}
