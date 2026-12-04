import { decodeHTMLStrict } from 'entities'
import { Lexer, type Token } from 'marked'
import type { RichText, RichTextDecoration } from '../types/block.js'
import type { ImportedLink } from './import-markdown.js'

type ResolveLink = (href: string) => ImportedLink

export function markdownRichText(text: string, resolve: ResolveLink): RichText {
  return inlineMarkdownTokens(Lexer.lexInline(text, { gfm: true }), resolve)
}

export function inlineMarkdownTokens(tokens: Token[], resolve: ResolveLink, marks: RichTextDecoration[] = []): RichText {
  const parts: RichText = []
  const tags: { name: string; mark: RichTextDecoration }[] = []
  for (const token of tokens) {
    const active = [...marks, ...tags.map(tag => tag.mark)]
    const append = (text: string, list = active) => {
      if (text) parts.push(list.length ? [text, list] : [text])
    }
    switch (token.type) {
      case 'strong': case 'em': case 'del': {
        const mark: RichTextDecoration = [token.type === 'strong' ? 'b' : token.type === 'em' ? 'i' : 's']
        if (token.tokens) parts.push(...inlineMarkdownTokens(token.tokens, resolve, [...active, mark]))
        else append(token.raw)
        break
      }
      case 'link': case 'image': {
        const target = resolve(decodeHTMLStrict(token.href))
        if (target.kind === 'missing') append(token.raw)
        else {
          const mark: RichTextDecoration = target.kind === 'page' ? ['p', target.value] : ['a', target.value]
          const linked = [...active, mark]
          if (token.tokens?.length) parts.push(...inlineMarkdownTokens(token.tokens, resolve, linked))
          else append(target.value, linked)
        }
        break
      }
      case 'codespan': append(token.text, [...active, ['c']]); break
      case 'escape': append(token.text); break
      case 'br': append('\n'); break
      case 'text':
        if (token.tokens?.length) parts.push(...inlineMarkdownTokens(token.tokens, resolve, active))
        else append(decodeHTMLStrict(token.text))
        break
      case 'html': {
        const raw = token.raw
        const color = /^<span data-color="([a-z_]+)">$/i.exec(raw)
        const close = /^<\/(u|code|span)>$/i.exec(raw)?.[1].toLowerCase()
        // Interpret only the inline tags emitted by our exporter. All other
        // HTML stays literal text and never enters the renderer as markup.
        if (/^<br\s*\/?>$/i.test(raw)) append('\n')
        else if (/^<u>$/i.test(raw)) tags.push({ name: 'u', mark: ['_'] })
        else if (/^<code>$/i.test(raw)) tags.push({ name: 'code', mark: ['c'] })
        else if (color) tags.push({ name: 'span', mark: ['h', color[1].toLowerCase()] })
        else if (close && tags.at(-1)?.name === close) tags.pop()
        else append(raw)
        break
      }
      default: append(token.raw)
    }
  }
  return parts
}
