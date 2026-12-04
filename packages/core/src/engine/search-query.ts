export interface SearchTerm {
  text: string
  quoted: boolean
}

export function searchTerms(query: string): SearchTerm[] {
  const terms: SearchTerm[] = []
  for (const [, phrase, word] of query.matchAll(/"([^"]*)"|([^"\s]+)/gu)) {
    const text = (phrase ?? word).trim()
    if (text) terms.push({ text, quoted: phrase !== undefined })
  }
  return terms
}

const latinWord = /[\p{Script=Latin}\p{N}_]/u

export function searchTermPattern({ text, quoted }: SearchTerm): string {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!quoted) return escaped
  // Quoted Latin words have word boundaries. CJK text does not use spaces to delimit words.
  const before = latinWord.test(text[0] ?? '') ? '(?<![\\p{Script=Latin}\\p{N}_])' : ''
  const after = latinWord.test(text.at(-1) ?? '') ? '(?![\\p{Script=Latin}\\p{N}_])' : ''
  return before + escaped + after
}

export function searchHighlights(terms: SearchTerm[]): RegExp | undefined {
  if (!terms.length) return
  return new RegExp([...terms].sort((a, b) => b.text.length - a.text.length).map(searchTermPattern).join('|'), 'giu')
}

export function escapeSearchLike(text: string): string {
  return text.replace(/[!%_]/g, character => '!' + character)
}
