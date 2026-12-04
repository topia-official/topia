import { HEADING_TYPES, type BlockType } from '../types/block.js'

interface Paragraph {
  type: BlockType
  text: string
  checked?: boolean
}

function parseLine(line: string): Paragraph {
  const markdown = line.trim()
  if (markdown === '---' || markdown === '***') return { type: 'divider', text: '' }
  const heading = /^(#{1,4}) (.*)$/.exec(markdown)
  if (heading) return { type: HEADING_TYPES[heading[1].length - 1], text: heading[2] }
  const todo = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(markdown)
  if (todo) return { type: 'to_do', text: todo[2], checked: todo[1].toLowerCase() === 'x' }
  const bullet = /^[-*]\s+(.*)$/.exec(markdown)
  if (bullet) return { type: 'bulleted_list', text: bullet[1] }
  const numbered = /^\d+\.\s+(.*)$/.exec(markdown)
  if (numbered) return { type: 'numbered_list', text: numbered[1] }
  if (markdown.startsWith('> ')) return { type: 'quote', text: markdown.slice(2) }
  return { type: 'text', text: line }
}

export function pasteParagraphs(text: string): Paragraph[] {
  const lines = text.split(/\r\n|[\r\n\u2029]/)
  // Typing and single-line range replacements are literal (including Markdown punctuation).
  return lines.length === 1 ? [{ type: 'text', text }] : lines.map(parseLine)
}
