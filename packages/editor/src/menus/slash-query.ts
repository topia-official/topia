import { EDITOR_TEXT_COLORS } from '../rich-text/schema.js'

export const colorAliases: Record<string, string> = {
  default: '默认', gray: '灰色', brown: '棕色', orange: '橙色', yellow: '黄色',
  green: '绿色', blue: '蓝色', purple: '紫色', pink: '粉色', red: '红色'
}

export function normalizeSlashQuery(query: string): string {
  return query.normalize('NFKC').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
}

export function slashQueryAtEnd(text: string): string | undefined {
  const multiWord = /(?:^|\s)\/([^/\r\n]+)$/u.exec(text)?.[1]
  if (multiWord?.match(/[ \t\u00a0\u3000]/u)) {
    const query = normalizeSlashQuery(multiWord)
    const first = query.split(' ')[0]
    if (first === 'turn' || first === 'color' || first === 'colour' || first === 'link' || first === 'mention' ||
        ['simple table', 'table view', 'table of contents'].some(term => term.startsWith(query)) ||
        EDITOR_TEXT_COLORS.some(color => color.id === first || colorAliases[color.id] === first)) {
      return multiWord
    }
  }
  return /(?:^|\s)\/([^\s/]*)$/u.exec(text)?.[1]
}
