import { Sparkles } from 'lucide-react'
import claudeRaw from '../assets/vendor-icons/claude.svg?raw'
import deepseekRaw from '../assets/vendor-icons/deepseek.svg?raw'
import doubaoRaw from '../assets/vendor-icons/doubao.svg?raw'
import geminiRaw from '../assets/vendor-icons/gemini.svg?raw'
import grokRaw from '../assets/vendor-icons/grok.svg?raw'
import kimiRaw from '../assets/vendor-icons/kimi.svg?raw'
import metaRaw from '../assets/vendor-icons/meta.svg?raw'
import mistralRaw from '../assets/vendor-icons/mistral.svg?raw'
import ollamaRaw from '../assets/vendor-icons/ollama.svg?raw'
import openaiRaw from '../assets/vendor-icons/openai.svg?raw'
import qwenRaw from '../assets/vendor-icons/qwen.svg?raw'
import zhipuRaw from '../assets/vendor-icons/zhipu.svg?raw'

export type AiVendorId =
  | 'deepseek'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'qwen'
  | 'meta'
  | 'xai'
  | 'mistral'
  | 'zhipu'
  | 'moonshot'
  | 'doubao'
  | 'ollama'
  | 'generic'

function cleanSvg(raw: string): string {
  return raw.replace(/<title>[\s\S]*?<\/title>/gi, '').trim()
}

const VENDOR_SVGS: Record<Exclude<AiVendorId, 'generic'>, string> = {
  deepseek: cleanSvg(deepseekRaw),
  openai: cleanSvg(openaiRaw),
  anthropic: cleanSvg(claudeRaw),
  google: cleanSvg(geminiRaw),
  qwen: cleanSvg(qwenRaw),
  meta: cleanSvg(metaRaw),
  xai: cleanSvg(grokRaw),
  mistral: cleanSvg(mistralRaw),
  zhipu: cleanSvg(zhipuRaw),
  moonshot: cleanSvg(kimiRaw),
  doubao: cleanSvg(doubaoRaw),
  ollama: cleanSvg(ollamaRaw)
}

export function detectAiVendor(model?: string, baseUrl?: string): AiVendorId {
  const m = (model ?? '').trim().toLowerCase()
  const u = (baseUrl ?? '').trim().toLowerCase()

  // 1. Model-name-first matching (accurate even on multi-vendor relays)
  if (m.includes('deepseek')) return 'deepseek'
  if (m.includes('claude') || m.includes('anthropic')) return 'anthropic'
  if (m.includes('gemini') || m.includes('gemma')) return 'google'
  if (m.includes('qwen') || m.includes('qwq')) return 'qwen'
  if (
    m.startsWith('gpt') ||
    m.includes('/gpt') ||
    m.includes('chatgpt') ||
    /^o[134](-|$)/.test(m) ||
    m.includes('/o1') ||
    m.includes('/o3') ||
    m.includes('/o4') ||
    m.includes('openai')
  ) {
    return 'openai'
  }
  if (m.includes('llama') || m.includes('meta-llama')) return 'meta'
  if (m.includes('grok') || m.includes('x-ai')) return 'xai'
  if (m.includes('mistral') || m.includes('mixtral') || m.includes('codestral')) return 'mistral'
  if (m.includes('glm') || m.includes('zhipu')) return 'zhipu'
  if (m.includes('kimi') || m.includes('moonshot')) return 'moonshot'
  if (m.includes('doubao') || m.includes('seed-')) return 'doubao'

  // 2. Fallback to provider baseUrl when model name is generic/custom
  if (u.includes('deepseek')) return 'deepseek'
  if (u.includes('anthropic')) return 'anthropic'
  if (u.includes('generativelanguage.googleapis')) return 'google'
  if (u.includes('dashscope')) return 'qwen'
  if (u.includes('api.openai.com')) return 'openai'
  if (u.includes('api.x.ai')) return 'xai'
  if (u.includes('mistral.ai')) return 'mistral'
  if (u.includes('bigmodel.cn')) return 'zhipu'
  if (u.includes('moonshot')) return 'moonshot'
  if (u.includes('volces.com')) return 'doubao'
  if (u.includes('11434') || u.includes('ollama')) return 'ollama'

  return 'generic'
}

export function AiVendorIcon({
  model,
  baseUrl,
  size = 14,
  className = ''
}: {
  model?: string
  baseUrl?: string
  size?: number
  className?: string
}) {
  const vendor = detectAiVendor(model, baseUrl)

  if (vendor === 'generic') {
    return <Sparkles size={size} className={`shrink-0 text-[var(--accent-blue)] ${className}`} aria-hidden />
  }

  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size }}
      className={`inline-flex shrink-0 items-center justify-center leading-none text-[var(--text-primary)] ${className}`}
      dangerouslySetInnerHTML={{ __html: VENDOR_SVGS[vendor] }}
    />
  )
}
