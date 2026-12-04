import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model'
import { readDateMention } from './date-mention.js'
import { inlineFontFamily, isInlineFont, type RichTextDecoration } from '@topia/core/shared'

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'inline*'
  },
  text: {
    group: 'inline'
  },
  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM() {
      return ['br']
    }
  }
}

const marks: Record<string, MarkSpec> = {
  bold: {
    parseDOM: [
      { tag: 'strong' },
      {
        tag: 'b',
        getAttrs: (node) => (node as HTMLElement).style.fontWeight !== 'normal' && null
      }
    ],
    toDOM() {
      return ['strong', 0]
    }
  },
  italic: {
    parseDOM: [{ tag: 'em' }, { tag: 'i' }],
    toDOM() {
      return ['em', 0]
    }
  },
  underline: {
    parseDOM: [{ tag: 'u' }],
    toDOM() {
      return ['u', 0]
    }
  },
  strike: {
    parseDOM: [{ tag: 's' }, { tag: 'del' }],
    toDOM() {
      return ['s', 0]
    }
  },
  font: {
    attrs: { value: {} },
    parseDOM: [{
      tag: 'span[data-ln-font]',
      getAttrs: dom => {
        const value = (dom as HTMLElement).dataset.lnFont
        return isInlineFont(value) ? { value } : false
      }
    }],
    toDOM(mark) {
      const value = mark.attrs.value
      return isInlineFont(value) ?
        ['span', { 'data-ln-font': value, style: 'font-family: ' + inlineFontFamily(value) }, 0] : ['span', 0]
    }
  },
  code: {
    excludes: '_',
    parseDOM: [{ tag: 'code' }],
    toDOM() {
      return ['code', { class: 'ln-inline-code' }, 0]
    }
  },
  color: {
    attrs: { value: { default: 'default' } },
    parseDOM: [
      {
        tag: 'span[data-ln-color]',
        getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.lnColor || 'default' })
      }
    ],
    toDOM(mark) {
      return ['span', { 'data-ln-color': mark.attrs.value, class: `ln-color-${mark.attrs.value}` }, 0]
    }
  },
  link: {
    attrs: { href: { default: '' } },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs: (dom) => ({ href: (dom as HTMLElement).getAttribute('href') || '' })
      }
    ],
    toDOM(mark) {
      return [
        'a',
        {
          href: mark.attrs.href,
          target: '_blank',
          rel: 'noopener noreferrer',
          draggable: 'false',
          class: 'ln-inline-link'
        },
        0
      ]
    }
  },
  mention: {
    attrs: { pageId: { default: '' }, labelSnapshot: { default: null } },
    inclusive: false,
    parseDOM: [
      {
        tag: 'span[data-ln-mention-page]',
        getAttrs: (dom) => {
          const data = (dom as HTMLElement).dataset
          return { pageId: data.lnMentionPage || '', labelSnapshot: data.lnMentionTitle ?? null }
        }
      }
    ],
    toDOM(mark) {
      return [
        'span',
        {
          'data-ln-mention-page': mark.attrs.pageId,
          'data-ln-mention-title': mark.attrs.labelSnapshot,
          class: 'ln-page-mention'
        },
        0
      ]
    }
  },
  storedAnnotation: {
    attrs: { decorations: {} },
    inclusive: false,
    parseDOM: [{
      tag: '[data-ln-date]',
      getAttrs: element => {
        const date = readDateMention((element as HTMLElement).dataset.lnDate)
        return date ? { decorations: [['d', date]] } : false
      }
    }],
    toDOM(mark) {
      const date = (mark.attrs.decorations as RichTextDecoration[]).find(decoration => decoration[0] === 'd')?.[1]
      if (date) return ['span', { 'data-ln-date': JSON.stringify(date), class: 'ln-date-mention' }, 0]
      return ['span', 0]
    }
  }
}

export const richTextSchema = new Schema({ nodes, marks })

export const EDITOR_TEXT_COLORS = [
  { id: 'default', label: 'Default' },
  { id: 'gray', label: 'Gray' },
  { id: 'brown', label: 'Brown' },
  { id: 'orange', label: 'Orange' },
  { id: 'yellow', label: 'Yellow' },
  { id: 'green', label: 'Green' },
  { id: 'blue', label: 'Blue' },
  { id: 'purple', label: 'Purple' },
  { id: 'pink', label: 'Pink' },
  { id: 'red', label: 'Red' }
] as const

export const EDITOR_BACKGROUND_COLORS = [
  { id: 'default', label: 'Default background' },
  { id: 'gray_background', label: 'Gray background' },
  { id: 'brown_background', label: 'Brown background' },
  { id: 'orange_background', label: 'Orange background' },
  { id: 'yellow_background', label: 'Yellow background' },
  { id: 'green_background', label: 'Green background' },
  { id: 'blue_background', label: 'Blue background' },
  { id: 'purple_background', label: 'Purple background' },
  { id: 'pink_background', label: 'Pink background' },
  { id: 'red_background', label: 'Red background' }
] as const

export type EditorColor = (typeof EDITOR_TEXT_COLORS | typeof EDITOR_BACKGROUND_COLORS)[number]['id']

export function isEditorColor(value: unknown): value is EditorColor {
  return EDITOR_TEXT_COLORS.some(color => color.id === value) || EDITOR_BACKGROUND_COLORS.some(color => color.id === value)
}
