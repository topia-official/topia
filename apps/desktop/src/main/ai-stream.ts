import type { AiProgress } from '../shared/ipc'

export interface OpenAiToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

interface Message {
  content?: string | null
  reasoning?: string
  reasoning_content?: string
  tool_calls?: OpenAiToolCall[]
}

export interface RawChatPayload {
  model?: string
  choices?: { message?: Message }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
}

interface Chunk extends Omit<RawChatPayload, 'choices'> {
  error?: { message?: string }
  choices?: { index?: number; finish_reason?: string; delta?: Omit<Message, 'tool_calls'> & {
    tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[]
  } }[]
}

// Network chunks may split a UTF-8 character, a CRLF, or a tool's JSON arguments.
export async function readChatStream(res: Response, emit: (progress: AiProgress) => void): Promise<RawChatPayload> {
  if (!res.body) throw new Error('Empty response stream')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  const message: Message = { content: '' }
  const payload: RawChatPayload = { choices: [{ message }] }
  const calls = new Map<number, OpenAiToolCall>()
  let pending = '', data: string[] = []
  let done = false, finished = false, thinking = false
  function frame() {
    const raw = data.join('\n')
    data = []
    if (!raw) return
    if (raw.trim() === '[DONE]') { done = true; return }
    const chunk: Chunk = JSON.parse(raw)
    if (chunk.error) throw new Error(chunk.error.message || 'AI provider stream error')
    if (chunk.model) payload.model = chunk.model
    if (chunk.usage) payload.usage = chunk.usage
    const choice = chunk.choices?.find(item => !item.index)
    if (choice?.finish_reason) finished = true
    const delta = choice?.delta
    if (!delta) return
    if (!thinking && (delta.reasoning_content || delta.reasoning)) {
      thinking = true
      emit({ type: 'thinking' })
    }
    if (delta.content) {
      message.content += delta.content
      emit({ type: 'text', text: delta.content })
    }
    for (const part of delta.tool_calls ?? []) {
      const call = calls.get(part.index) ?? { id: '', type: 'function', function: { name: '', arguments: '' } }
      call.id += part.id ?? ''
      call.function.name += part.function?.name ?? ''
      call.function.arguments += part.function?.arguments ?? ''
      calls.set(part.index, call)
    }
    if (delta.reasoning_content) message.reasoning_content = (message.reasoning_content ?? '') + delta.reasoning_content
  }
  try {
    while (!done) {
      const chunk = await reader.read()
      pending += decoder.decode(chunk.value, { stream: !chunk.done })
      if (chunk.done) pending += '\n\n'
      let end: number
      while (!done && (end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).replace(/\r$/, '')
        pending = pending.slice(end + 1)
        if (!line) frame()
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
      }
      if (chunk.done) break
    }
    if (!done && !finished) throw new Error('AI response stream interrupted')
    if (calls.size) message.tool_calls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call)
    return payload
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
