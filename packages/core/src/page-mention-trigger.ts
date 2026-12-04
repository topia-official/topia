export interface PageMentionTrigger {
  prefix: '@' | '[[' | '+'
  from: number
  query: string
}

export function pageMentionTrigger(textBefore: string): PageMentionTrigger | undefined {
  // Allow inline mentions after CJK text and punctuation while keeping email addresses literal.
  const match = /(\[\[|(?<![\p{L}\p{N}_.%+\-])@|(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])@|(?<!\S)\+)([^@[\]\r\n]{0,120})$/u.exec(textBefore)
  if (!match) return
  const [prefix, query] = match.slice(1) as [PageMentionTrigger['prefix'], string]
  const escapes = textBefore.slice(0, match.index).match(/\\+$/)?.[0].length ?? 0
  if (escapes % 2 || /^\s/.test(query) || (prefix === '+' && /^\p{N}/u.test(query))) return
  return { prefix, from: match.index, query }
}
