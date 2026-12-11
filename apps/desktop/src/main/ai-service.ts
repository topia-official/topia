import { readChatStream, type RawChatPayload } from './ai-stream'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { richTextToPlainText, type TopiaEngine } from '@topia/core'
import { handleMcpToolCall, availableMcpTools, WRITE_TOOLS } from '../../../mcp/src/tools'
import type {
  AiProgress,
  AiCompletionRequest,
  AiCompletionResult,
  AiConfig,
  AiProviderPreset,
  AiProviderProfile,
  AiReasoningEffort,
  AiToolCallRecord
} from '../shared/ipc'

const REQUEST_TIMEOUT_MS = 60_000

const DEFAULT_MODELS_BY_PRESET: Record<AiProviderPreset, string[]> = {
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
  siliconflow: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1'],
  ollama: ['qwen2.5:7b', 'deepseek-r1:8b', 'llama3.2:latest'],
  custom: []
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  preset: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  models: [...DEFAULT_MODELS_BY_PRESET.deepseek],
  reasoningEffort: 'medium',
  contextWindow: 64_000
}

const VALID_PRESETS = new Set<AiProviderPreset>(['deepseek', 'openai', 'siliconflow', 'ollama', 'custom'])
const VALID_EFFORTS = new Set<AiReasoningEffort>(['off', 'low', 'medium', 'high'])

function configFilePath(userDataDir: string): string {
  return join(userDataDir, 'ai-config.json')
}

function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('API Base URL must start with http:// or https://')
  }
  return trimmed
}

function chatCompletionsUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  if (normalized.endsWith('/chat/completions')) return normalized
  return `${normalized}/chat/completions`
}

function modelsListUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl).replace(/\/chat\/completions$/, '')
  return `${normalized}/models`
}

function normalizeModelList(preset: AiProviderPreset, primaryModel: string, models?: string[]): string[] {
  const seed = Array.isArray(models) && models.length > 0 ? models : DEFAULT_MODELS_BY_PRESET[preset]
  const set = new Set<string>()
  if (primaryModel.trim()) set.add(primaryModel.trim())
  for (const m of seed) {
    if (typeof m === 'string' && m.trim()) set.add(m.trim())
  }
  return [...set]
}

function normalizeProviders(
  rawProviders: AiConfig['providers'],
  activePreset: AiProviderPreset,
  activeProfile: AiProviderProfile
): Partial<Record<AiProviderPreset, AiProviderProfile>> {
  const result: Partial<Record<AiProviderPreset, AiProviderProfile>> = {}
  if (rawProviders && typeof rawProviders === 'object') {
    for (const key of VALID_PRESETS) {
      const entry = rawProviders[key]
      if (!entry || typeof entry !== 'object') continue
      const model = typeof entry.model === 'string' ? entry.model.trim() : ''
      result[key] = {
        baseUrl: typeof entry.baseUrl === 'string' ? entry.baseUrl.trim().replace(/\/+$/, '') : '',
        apiKey: typeof entry.apiKey === 'string' ? entry.apiKey.trim() : '',
        model,
        models: normalizeModelList(key, model, entry.models)
      }
    }
  }
  result[activePreset] = activeProfile
  return result
}

export function readAiConfig(userDataDir: string): AiConfig {
  const filePath = configFilePath(userDataDir)
  try {
    if (!existsSync(filePath)) return { ...DEFAULT_AI_CONFIG }
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<AiConfig>
    const preset: AiProviderPreset =
      raw.preset && VALID_PRESETS.has(raw.preset) ? raw.preset : DEFAULT_AI_CONFIG.preset
    const model =
      typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : DEFAULT_AI_CONFIG.model
    const baseUrl =
      typeof raw.baseUrl === 'string' && raw.baseUrl.trim() ? raw.baseUrl.trim() : DEFAULT_AI_CONFIG.baseUrl
    const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey : ''
    const models = normalizeModelList(preset, model, raw.models)
    const reasoningEffort: AiReasoningEffort =
      raw.reasoningEffort && VALID_EFFORTS.has(raw.reasoningEffort) ? raw.reasoningEffort : 'medium'
    const providers = normalizeProviders(raw.providers, preset, { baseUrl, apiKey, model, models })
    return {
      enabled: Boolean(raw.enabled),
      preset,
      baseUrl,
      apiKey,
      model,
      models,
      providers,
      reasoningEffort,
      contextWindow: typeof raw.contextWindow === 'number' && raw.contextWindow >= 4096 ? raw.contextWindow : 64_000
    }
  } catch {
    return { ...DEFAULT_AI_CONFIG }
  }
}

export function saveAiConfig(userDataDir: string, input: AiConfig): AiConfig {
  const preset: AiProviderPreset = VALID_PRESETS.has(input.preset) ? input.preset : 'custom'
  const model = input.model.trim()
  const baseUrl = input.baseUrl.trim().replace(/\/+$/, '')
  const apiKey = input.apiKey.trim()
  const models = normalizeModelList(preset, model, input.models)
  const reasoningEffort: AiReasoningEffort =
    input.reasoningEffort && VALID_EFFORTS.has(input.reasoningEffort) ? input.reasoningEffort : 'medium'
  const providers = normalizeProviders(input.providers, preset, { baseUrl, apiKey, model, models })
  const next: AiConfig = {
    enabled: Boolean(input.enabled),
    preset,
    baseUrl,
    apiKey,
    model,
    models,
    providers,
    reasoningEffort,
    contextWindow: typeof input.contextWindow === 'number' && input.contextWindow >= 4096 ? input.contextWindow : 64_000
  }
  mkdirSync(userDataDir, { recursive: true })
  writeFileSync(configFilePath(userDataDir), JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  return next
}

export async function fetchAiModels(config: AiConfig): Promise<string[]> {
  const url = modelsListUrl(config.baseUrl)
  const headers: Record<string, string> = {}
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    const payload = (await res.json()) as {
      data?: Array<{ id?: string }>
      models?: Array<{ name?: string; id?: string }>
    }
    const list: string[] = (payload.data ?? payload.models ?? [])
      .map((item) => {
        if ('id' in item && typeof item.id === 'string') return item.id
        if ('name' in item && typeof item.name === 'string') return item.name
        return ''
      })
      .filter(Boolean)
    return normalizeModelList(config.preset, config.model, list)
  } finally {
    clearTimeout(timer)
  }
}

async function sendChatRequest(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
}

function buildOpenAiTools(allowEdit: boolean) {
  return availableMcpTools(!allowEdit).map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema
    }
  }))
}

function summarizeToolCall(name: string, args: Record<string, unknown>, ok: boolean, errMsg?: string): string {
  if (!ok) return `${name}: ${errMsg ?? 'failed'}`
  switch (name) {
    case 'update_workspace_style': {
      const parts: string[] = []
      if (args.font) parts.push(`font → ${String(args.font)}`)
      if (typeof args.fullWidth === 'boolean') parts.push(`fullWidth → ${String(args.fullWidth)}`)
      if (typeof args.smallText === 'boolean') parts.push(`smallText → ${String(args.smallText)}`)
      if (typeof args.showOutline === 'boolean') parts.push(`outline → ${String(args.showOutline)}`)
      return parts.length > 0 ? `Updated global style (${parts.join(', ')})` : 'Updated global workspace style'
    }
    case 'create_page':
      return `Created page "${String(args.title ?? 'Untitled')}"`
    case 'append_markdown':
      return 'Appended content to page'
    case 'replace_page_content':
      return 'Rewrote & reformatted page content'
    case 'edit_blocks':
      return 'Edited workspace blocks'
    case 'update_block':
      return 'Updated block content'
    case 'move_page':
      return 'Moved page location'
    case 'trash_blocks':
      return 'Moved block(s) to Trash'
    case 'restore_from_trash':
      return Array.isArray(args.blockIds) && args.blockIds.length > 0
        ? `Restored ${args.blockIds.length} item(s) from Trash`
        : 'Listed Trash items'
    case 'create_database':
      return `Created database "${String(args.name ?? 'Untitled')}"`
    case 'create_database_row':
      return `Added row "${String(args.title ?? 'Untitled')}"`
    case 'update_database_row':
      return 'Updated database row'
    case 'add_comment':
      return 'Added review comment'
    case 'write_css_snippet':
      return `Applied CSS snippet "${String(args.filename ?? 'custom.css')}"`
    case 'read_page':
      return 'Read page content'
    case 'search_workspace':
      return `Searched "${String(args.query ?? '')}"`
    case 'get_page_tree':
      return 'Listed workspace pages'
    default:
      return name
  }
}

async function callOpenAiCompatible(
  config: AiConfig,
  request: AiCompletionRequest,
  engine?: TopiaEngine,
  signal?: AbortSignal,
  emit?: (progress: AiProgress) => void
): Promise<AiCompletionResult> {
  const targetModel = request.model?.trim() || config.model.trim()
  if (!config.baseUrl.trim()) throw new Error('Please configure API Base URL first')
  if (!targetModel) throw new Error('Please configure Model name first')

  const url = chatCompletionsUrl(config.baseUrl)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  }
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`
  }

  const effort = request.reasoningEffort ?? config.reasoningEffort ?? 'off'
  const isReasoningModel = /reasoner|^o[134]/i.test(targetModel)
  const allowEdit = request.allowEdit !== false
  let toolsEnabled = Boolean(request.enableTools && engine)
  const openAiTools = toolsEnabled ? buildOpenAiTools(allowEdit) : undefined

  const conversation: Array<Record<string, unknown>> = request.messages.map((m) => ({
    role: m.role,
    content: m.content
  }))
  const executedTools: AiToolCallRecord[] = []
  let combinedReasoning = ''
  let precedingText = ''
  let useStream = Boolean(emit)
  let lastModel = targetModel
  let lastUsage: AiCompletionResult['usage']

  const MAX_TOOL_ROUNDS = 6

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    signal?.throwIfAborted()
    const baseBody: Record<string, unknown> = {
      model: targetModel,
      messages: conversation,
      ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
      ...(toolsEnabled && openAiTools && round < MAX_TOOL_ROUNDS - 1 ? { tools: openAiTools, tool_choice: 'auto' } : {}),
      stream: useStream
    }
    if (!isReasoningModel) {
      baseBody.temperature = request.temperature ?? 0.4
    }

    const bodyWithEffort = effort !== 'off' ? { ...baseBody, reasoning_effort: effort } : baseBody
    let res = await sendChatRequest(url, headers, bodyWithEffort, signal)

    const unsupported = () => res.status === 400 || res.status === 422
    // Retry a rejected option only before receiving an accepted completion.
    if (unsupported() && useStream && /stream/i.test(await res.clone().text())) {
      useStream = false
      baseBody.stream = false
      res = await sendChatRequest(url, headers, { ...bodyWithEffort, stream: false }, signal)
    }
    if (unsupported() && effort !== 'off') res = await sendChatRequest(url, headers, baseBody, signal)
    if (unsupported() && baseBody.tools) {
      toolsEnabled = false
      const { tools, tool_choice, ...plain } = baseBody
      res = await sendChatRequest(url, headers, plain, signal)
    }

    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        const errBody = (await res.json()) as { error?: { message?: string }; message?: string }
        const msg = errBody.error?.message || errBody.message
        if (msg) detail = `${detail}: ${msg}`
      } catch {
        // Ignore non-JSON error body
      }
      throw new Error(detail)
    }

    const payload: RawChatPayload = emit && res.headers.get('content-type')?.includes('text/event-stream')
      ? await readChatStream(res, emit)
      : await res.json()
    signal?.throwIfAborted()
    const msg = payload.choices?.[0]?.message
    lastModel = payload.model || targetModel
    if (payload.usage) {
      lastUsage = {
        promptTokens: payload.usage.prompt_tokens,
        completionTokens: payload.usage.completion_tokens,
        totalTokens: payload.usage.total_tokens
      }
    }
    const stepReasoning = (msg?.reasoning_content || msg?.reasoning)?.trim()
    if (stepReasoning) {
      combinedReasoning = combinedReasoning ? `${combinedReasoning}\n\n${stepReasoning}` : stepReasoning
    }

    const toolCalls = msg?.tool_calls
    if (toolsEnabled && engine && Array.isArray(toolCalls) && toolCalls.length > 0 && round < MAX_TOOL_ROUNDS - 1) {
      conversation.push({
        ...(msg?.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}),
        role: 'assistant',
        content: msg?.content ?? null,
        tool_calls: toolCalls
      })

      if (emit && msg?.content) {
        precedingText += msg.content + '\n\n'
        emit({ type: 'text', text: res.headers.get('content-type')?.includes('text/event-stream') ? '\n\n' : msg.content + '\n\n' })
      }
      for (const tc of toolCalls) {
        const fnName = tc.function?.name ?? ''
        await new Promise<void>(resolve => setImmediate(resolve))
        signal?.throwIfAborted()
        emit?.({ type: 'tool-start', name: fnName })
        const ids = new Set<string>()
        const unsubscribe = engine.subscribe(event => event.changed.block.forEach(id => ids.add(id)))
        try {
          const parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>
          const toolResult = handleMcpToolCall(engine, fnName, parsedArgs, !allowEdit)
          const record: AiToolCallRecord = { name: fnName, ok: true, summary: summarizeToolCall(fnName, parsedArgs, true) }
          if (WRITE_TOOLS.has(fnName) && !(fnName === 'restore_from_trash' && !ids.size)) {
            record.saved = true
            record.changedBlocks = [...ids].map(id => {
              const block = engine.getBlock(id)
              return { id, pageId: block && engine.tx.visibleOwningPageId(block),
                title: richTextToPlainText(block?.properties.title).slice(0, 72) || block?.type || id }
            })
          }
          executedTools.push(record)
          emit?.({ type: 'tool-end', record })
          const serialized = JSON.stringify(toolResult)
          conversation.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: serialized.length > 10_000 ? `${serialized.slice(0, 10_000)}…(truncated)` : serialized
          })
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err)
          executedTools.push({
            name: fnName,
            ok: false,
            summary: summarizeToolCall(fnName, {}, false, errMsg)
          })
          emit?.({ type: 'tool-end', record: executedTools[executedTools.length - 1] })
          conversation.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({ error: errMsg })
          })
        } finally { unsubscribe() }
      }
      continue
    }

    if (!msg?.content?.trim()) throw new Error('The model returned no answer. Please try again.')
    return {
      content: (precedingText + msg.content).trim(),
      reasoning: combinedReasoning || undefined,
      model: lastModel,
      toolCalls: executedTools.length > 0 ? executedTools : undefined,
      usage: lastUsage
    }
  }

  throw new Error('AI tool round limit reached')
}

export async function testAiConnection(
  config: AiConfig
): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
  const started = Date.now()
  try {
    const result = await callOpenAiCompatible(config, {
      messages: [
        { role: 'system', content: 'Reply with OK only.' },
        { role: 'user', content: 'Ping' }
      ],
      reasoningEffort: 'off',
      temperature: 0,
      maxTokens: 12
    })
    const latencyMs = Date.now() - started
    return {
      ok: true,
      latencyMs,
      message: `${result.model} (${latencyMs}ms)`
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function runAiCompletion(
  userDataDir: string,
  engine: TopiaEngine,
  request: AiCompletionRequest,
  signal?: AbortSignal,
  emit?: (progress: AiProgress) => void
): Promise<AiCompletionResult> {
  const config = readAiConfig(userDataDir)
  if (!config.baseUrl.trim() || !config.model.trim()) {
    throw new Error('Please configure your AI provider and model in Settings -> AI first.')
  }
  return callOpenAiCompatible(config, request, engine, signal, emit)
}
