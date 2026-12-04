// Stable IDs travel with a document. The stack resolves to fonts already on
// the device, with category fallbacks for other systems and scripts.
export const inlineFonts = {
  arial: { label: 'Arial', family: 'Arial, "Liberation Sans", sans-serif' },
  avenir: { label: 'Avenir', family: '"Avenir Next", Avenir, "Segoe UI", sans-serif' },
  georgia: { label: 'Georgia', family: 'Georgia, "DejaVu Serif", serif' },
  baskerville: { label: 'Baskerville', family: 'Baskerville, "Palatino Linotype", "Book Antiqua", serif' },
  times: { label: 'Times New Roman', family: '"Times New Roman", "Liberation Serif", serif' },
  mono: { label: 'Monospace', family: 'Menlo, Consolas, "Liberation Mono", monospace' },
  courier: { label: 'Courier New', family: '"Courier New", "Liberation Mono", monospace' },
  cjkSans: { label: '黑体 · Chinese Sans', family: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif' },
  cjkSerif: { label: '宋体 · Song', family: '"Songti SC", SimSun, "Noto Serif CJK SC", serif' },
  cjkKai: { label: '楷体 · Kai', family: 'Kaiti, "Kaiti SC", KaiTi, "AR PL KaitiM GB", "Songti SC", "Noto Serif CJK SC", serif' }
} as const

type PresetFontId = keyof typeof inlineFonts
export type ImportedInlineFontId = `imported:${string}`
export type InlineFontId = PresetFontId | ImportedInlineFontId

export interface WorkspaceFont {
  assetId: string
  name: string
  mimeType: string
}

function isPresetFont(value: string): value is PresetFontId {
  return Object.hasOwn(inlineFonts, value)
}

export function isInlineFont(value: unknown): value is InlineFontId {
  return typeof value === 'string' && (isPresetFont(value) ||
    /^imported:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value))
}

export function importedFontFamily(assetId: string): string {
  return 'Topia Font ' + assetId
}

export function inlineFontFamily(id: InlineFontId): string {
  if (isPresetFont(id)) return inlineFonts[id].family
  if (isInlineFont(id)) return JSON.stringify(importedFontFamily(id.slice(9))) + ', var(--font-sans, sans-serif)'
  return 'inherit'
}

export const MAX_FONT_BYTES = 64 * 1024 * 1024

export function workspaceFontMimeType(filename: string, bytes: Uint8Array): string | undefined {
  if (bytes.byteLength < 12 || bytes.byteLength > MAX_FONT_BYTES) return
  const signature = Array.from(bytes.subarray(0, 4))
  const magic = String.fromCharCode(...signature)
  const extension = /\.(ttf|otf|woff2?)$/i.exec(filename)?.[1]?.toLowerCase()
  switch (extension) {
    case 'ttf': if (magic === '\0\x01\0\0' || magic === 'true') return 'font/ttf'; break
    case 'otf': if (magic === 'OTTO') return 'font/otf'; break
    case 'woff': if (magic === 'wOFF') return 'font/woff'; break
    case 'woff2': if (magic === 'wOF2') return 'font/woff2'; break
  }
}
