import hljs from 'highlight.js/lib/core'
import type { LanguageFn } from 'highlight.js'

const grammars = {
  'plain text': { label: 'Plain text', aliases: ['text', 'plain', 'plaintext', 'txt', 'none'] },
  bash: { label: 'Bash', aliases: ['sh', 'shell', 'zsh'], load: () => import('highlight.js/lib/languages/bash') },
  c: { label: 'C', load: () => import('highlight.js/lib/languages/c') },
  cpp: { label: 'C++', aliases: ['c++', 'cc', 'cxx'], load: () => import('highlight.js/lib/languages/cpp') },
  csharp: { label: 'C#', aliases: ['cs', 'c#'], load: () => import('highlight.js/lib/languages/csharp') },
  css: { label: 'CSS', load: () => import('highlight.js/lib/languages/css') },
  diff: { label: 'Diff', load: () => import('highlight.js/lib/languages/diff') },
  go: { label: 'Go', aliases: ['golang'], load: () => import('highlight.js/lib/languages/go') },
  html: { label: 'HTML', aliases: ['xml', 'svg'], load: () => import('highlight.js/lib/languages/xml') },
  java: { label: 'Java', load: () => import('highlight.js/lib/languages/java') },
  javascript: { label: 'JavaScript', aliases: ['js', 'jsx', 'mjs'], load: () => import('highlight.js/lib/languages/javascript') },
  json: { label: 'JSON', load: () => import('highlight.js/lib/languages/json') },
  kotlin: { label: 'Kotlin', aliases: ['kt', 'kts'], load: () => import('highlight.js/lib/languages/kotlin') },
  lua: { label: 'Lua', load: () => import('highlight.js/lib/languages/lua') },
  markdown: { label: 'Markdown', aliases: ['md'], load: () => import('highlight.js/lib/languages/markdown') },
  python: { label: 'Python', aliases: ['py'], load: () => import('highlight.js/lib/languages/python') },
  ruby: { label: 'Ruby', aliases: ['rb'], load: () => import('highlight.js/lib/languages/ruby') },
  rust: { label: 'Rust', aliases: ['rs'], load: () => import('highlight.js/lib/languages/rust') },
  sql: { label: 'SQL', load: () => import('highlight.js/lib/languages/sql') },
  swift: { label: 'Swift', load: () => import('highlight.js/lib/languages/swift') },
  typescript: { label: 'TypeScript', aliases: ['ts', 'tsx', 'mts'], load: () => import('highlight.js/lib/languages/typescript') },
  yaml: { label: 'YAML', aliases: ['yml'], load: () => import('highlight.js/lib/languages/yaml') }
} satisfies Record<string, { label: string; aliases?: string[]; load?: () => Promise<{ default: LanguageFn }> }>

type CodeLanguage = keyof typeof grammars
export const codeLanguages = Object.entries(grammars).map(([value, { label }]) => ({ value, label }))
const names = new Map<string, CodeLanguage>()
for (const key of Object.keys(grammars) as CodeLanguage[]) {
  names.set(key, key)
  const entry = grammars[key]
  if ('aliases' in entry) for (const alias of entry.aliases) names.set(alias, key)
}

const highlighter = hljs.newInstance()
const loading = new Map<CodeLanguage, Promise<boolean>>()

export function codeLanguage(value: string): CodeLanguage | undefined {
  return names.get(value.trim().toLowerCase())
}

export async function loadCodeLanguage(key: CodeLanguage): Promise<boolean> {
  const entry = grammars[key]
  if (!('load' in entry)) return false
  if (!loading.has(key)) {
    loading.set(key, entry.load().then(({ default: grammar }) => {
      highlighter.registerLanguage(key, grammar)
      return true
    }).catch(() => {
      loading.delete(key)
      return false
    }))
  }
  return loading.get(key)!
}

export function highlightCode(key: CodeLanguage, text: string): string | undefined {
  if (!text || text.length > 50_000 || !highlighter.getLanguage(key)) return
  // The library escapes the source and emits markup only for syntax tokens.
  return highlighter.highlight(text, { language: key, ignoreIllegals: true }).value
}
