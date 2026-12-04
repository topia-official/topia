import en from 'emojibase-data/en/data.json'
import zh from 'emojibase-data/zh/data.json'
import { pageIconGlyphs, symbolPageIcon, type PageIconColor } from '@topia/core/page-icon'
import iconTags from './lucide-search.json'

export const emojiGroups = ['People', 'Nature', 'Food & Drink', 'Activities', 'Travel & Places', 'Objects', 'Symbols', 'Flags'] as const

const unicodeGroups: Record<number, typeof emojiGroups[number]> = {
  0: 'People', 1: 'People', 3: 'Nature', 4: 'Food & Drink',
  5: 'Travel & Places', 6: 'Activities', 7: 'Objects', 8: 'Symbols', 9: 'Flags'
}

export interface IconChoice {
  value: string
  name: string
  search: string
}

type Emoji = IconChoice & {
  group: typeof emojiGroups[number]
  labels: string[]
  skins?: { value: string; tone: number | number[] }[]
}

const chinese = new Map(zh.map(emoji => [emoji.hexcode, emoji]))
const termsByIcon = iconTags as Record<string, string>

export function normalizeIconSearch(text: string) {
  return text.normalize('NFKC').toLowerCase().replaceAll('\uFE0F', '').replaceAll('-', ' ').trim()
}

export const emojis: Emoji[] = en.flatMap(entry => {
  const group = typeof entry.group === 'number' ? unicodeGroups[entry.group] : undefined
  if (!group) return []
  const translation = chinese.get(entry.hexcode)
  return [{
    value: entry.emoji, name: entry.label, group,
    labels: [entry.emoji, entry.label, translation?.label ?? ''].map(normalizeIconSearch),
    search: normalizeIconSearch([entry.emoji, entry.label, ...(entry.tags ?? []),
      translation?.label, ...(translation?.tags ?? []), ...(entry.skins?.map(skin => skin.emoji) ?? [])].join(' ')),
    skins: entry.skins?.flatMap(skin => skin.tone ? [{ value: skin.emoji, tone: skin.tone }] : [])
  }]
})

export function tonedEmoji(emoji: Emoji, tone: number) {
  return emoji.skins?.find(skin => Array.isArray(skin.tone)
    ? skin.tone.every(value => value === tone)
    : skin.tone === tone)?.value ?? emoji.value
}

export function matchesIcon(choice: IconChoice, query: string) {
  return normalizeIconSearch(query).split(/\s+/).every(term => choice.search.includes(term))
}

export function emojiChoicesFor(group: string, query: string, tone: number): IconChoice[] {
  const term = normalizeIconSearch(query)
  const matches = emojis.filter(emoji => term ? matchesIcon(emoji, term) : emoji.group === group)
  if (term) matches.sort((a, b) => Number(b.labels.includes(term)) - Number(a.labels.includes(term)))
  return matches.map(emoji => {
    const exact = term && [emoji.value, ...(emoji.skins?.map(skin => skin.value) ?? [])]
      .find(value => normalizeIconSearch(value) === term)
    return { ...emoji, value: exact || tonedEmoji(emoji, tone) }
  })
}

export const symbolGroups = ['Recent', 'All icons', 'Work & study', 'Technology', 'People', 'Nature', 'Food & Drink', 'Activities', 'Travel & Places', 'Objects', 'Symbols'] as const
const groupKeywords: Record<Exclude<typeof symbolGroups[number], 'Recent' | 'All icons'>, string> = {
  'Work & study': 'work education school office documents file book folder writing pencil calendar',
  Technology: 'technology computer code database plugin development software screen network',
  People: 'people person human face hands smiley user',
  Nature: 'nature animal wildlife leaf forest flower plant weather',
  'Food & Drink': 'food drink kitchen cooking beverage fruit vegetable',
  Activities: 'sports exercise fitness games music art entertainment',
  'Travel & Places': 'travel transport vehicles navigation building location',
  Objects: 'shapes object devices tools furniture wearable clothing package',
  Symbols: 'symbols arrow sign currency status alert math shapes'
}

const chineseSynonyms: Record<string, string> = {
  book: '书 书籍 阅读', bookmark: '书签 收藏', folder: '文件夹 目录', file: '文件 文档',
  notebook: '笔记 笔记本', pencil: '铅笔 写作', pen: '笔 写作', calendar: '日历 日期', clock: '时间 时钟',
  house: '家庭 房子 主页', search: '搜索 查找', heart: '爱心 收藏', star: '星星 收藏',
  dog: '狗 宠物', cat: '猫 宠物', coffee: '咖啡', rocket: '火箭 太空', plane: '飞机 旅行',
  user: '用户 人物', settings: '设置 齿轮', phone: '手机 电话', music: '音乐 音符',
  camera: '相机 照片', image: '图片 照片', bulb: '灯泡 灵感', key: '钥匙',
  database: '数据库', table: '表格', check: '勾 任务 完成', circle: '圆形', arrow: '箭头 方向'
}

const symbols = Object.keys(pageIconGlyphs).map(name => {
  const index = normalizeIconSearch(name + ' ' + (termsByIcon[name] ?? ''))
  const words = new Set(index.split(/\s+/))
  const groups = Object.entries(groupKeywords).filter(([, keywords]) =>
    keywords.split(' ').some(word => words.has(word))).map(([group]) => group)
  return {
    name, groups, search: [index, ...Object.entries(chineseSynonyms).flatMap(([word, translation]) =>
      words.has(word) ? [translation] : [])].join(' ')
  }
})

export function symbolChoices(color: PageIconColor, group: typeof symbolGroups[number], query: string): IconChoice[] {
  const term = normalizeIconSearch(query)
  const choices = symbols.filter(icon => term || group === 'All icons' || icon.groups.includes(group))
    .map(icon => ({ value: symbolPageIcon(icon.name, color), name: icon.name.replaceAll('-', ' '), search: icon.search }))
    .filter(icon => matchesIcon(icon, term))
  return term ? choices.sort((a, b) => Number(b.name === term) - Number(a.name === term)) : choices
}
