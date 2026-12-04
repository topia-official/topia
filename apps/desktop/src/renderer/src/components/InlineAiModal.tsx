import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, Check, Copy, CornerDownLeft, RefreshCw, Replace, Sparkles, X } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import { AiMarkdown } from './AiMarkdown'

export interface InlineAiContext {
  blockId?: string
  selectedText: string
  pageTitle: string
  pageText: string
}

interface InlineAiModalProps {
  context: InlineAiContext | null
  onClose: () => void
  onReplaceBlock: (blockId: string, text: string) => Promise<void>
  onInsertBelow: (afterBlockId: string | undefined, text: string) => Promise<void>
}

interface AiPresetAction {
  id: string
  zh: string
  en: string
  prompt: string
}

const PRESET_ACTIONS: readonly AiPresetAction[] = [
  {
    id: 'polish',
    zh: '润色优化',
    en: 'Improve writing',
    prompt: '请润色以下内容，使其更清晰流畅、表达更自然，保持原意和语言一致。直接输出结果，不要加多余解释。'
  },
  {
    id: 'shorter',
    zh: '精简提炼',
    en: 'Make shorter',
    prompt: '请将以下内容精简压缩，保留最核心的信息，语言简洁有力。直接输出结果。'
  },
  {
    id: 'expand',
    zh: '扩写丰富',
    en: 'Expand',
    prompt: '请在保持原意的基础上适度扩写以下内容，补充细节和逻辑展开，使其更完整。直接输出结果。'
  },
  {
    id: 'summarize',
    zh: '总结要点',
    en: 'Summarize',
    prompt: '请将以下内容总结为简洁清晰的要点列表（使用 - 列表格式）。直接输出结果。'
  },
  {
    id: 'translate',
    zh: '中英互译',
    en: 'Translate CN/EN',
    prompt: '如果以下内容主要是中文，请翻译成地道自然的英文；如果主要是英文，请翻译成地道自然的中文。直接输出译文。'
  },
  {
    id: 'todos',
    zh: '提取待办',
    en: 'Extract to-dos',
    prompt: '请从以下内容中提取具体可执行的待办事项，每行以 "- [ ] " 开头。直接输出待办列表。'
  }
]

export function InlineAiModal({
  context,
  onClose,
  onReplaceBlock,
  onInsertBelow
}: InlineAiModalProps) {
  const t = useUiText()
  const [instruction, setInstruction] = useState('')
  const [lastPrompt, setLastPrompt] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState('')
  const [modelName, setModelName] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [applying, setApplying] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!context) return
    setInstruction('')
    setLastPrompt('')
    setResult('')
    setModelName('')
    setError('')
    setCopied(false)
    const timer = setTimeout(() => inputRef.current?.focus(), 20)
    return () => clearTimeout(timer)
  }, [context])

  useEffect(() => {
    if (!context) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [context, onClose])

  if (!context) return null

  const sourceText = context.selectedText.trim() || context.pageText.trim()

  async function runPrompt(promptText: string) {
    const trimmedPrompt = promptText.trim()
    if (!trimmedPrompt || loading) return
    setLoading(true)
    setError('')
    setLastPrompt(trimmedPrompt)
    try {
      const userContent = sourceText
        ? `指令：${trimmedPrompt}\n\n参考文本（页面《${context!.pageTitle || 'Untitled'}》）：\n${sourceText.slice(0, 6000)}`
        : `页面标题：《${context!.pageTitle || 'Untitled'}》\n\n指令：${trimmedPrompt}`

      const response = await window.topia.aiComplete({
        messages: [
          {
            role: 'system',
            content:
              'You are Topia AI, a concise and thoughtful writing assistant inside a personal knowledge base. Follow the user instruction directly and output clean Markdown/plain text without meta commentary.'
          },
          { role: 'user', content: userContent }
        ]
      })
      setResult(response.content)
      setModelName(response.model)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    void runPrompt(instruction)
  }

  async function handleReplace() {
    if (!context?.blockId || !result.trim() || applying) return
    setApplying(true)
    try {
      await onReplaceBlock(context.blockId, result.trim())
      onClose()
    } finally {
      setApplying(false)
    }
  }

  async function handleInsert() {
    if (!result.trim() || applying) return
    setApplying(true)
    try {
      await onInsertBelow(context?.blockId, result.trim())
      onClose()
    } finally {
      setApplying(false)
    }
  }

  function handleCopy() {
    if (!result) return
    void navigator.clipboard.writeText(result).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div
      data-inline-ai-modal=""
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Topia AI 写作助手', 'Topia AI Assistant')}
        className="w-full max-w-[580px] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl"
      >
        {/* Prompt Input Bar */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
          <Sparkles size={16} className={`shrink-0 text-[var(--accent-blue)] ${loading ? 'animate-pulse' : ''}`} />
          <input
            ref={inputRef}
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            disabled={loading}
            placeholder={
              context.selectedText.trim()
                ? t('让 AI 处理选中的内容，或点下方快捷指令…', 'Tell AI what to do with the selection, or pick an action…')
                : t('让 AI 基于当前页面写作、总结或生成内容…', 'Ask AI to write, summarize, or brainstorm for this page…')
            }
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {instruction.trim() && (
            <button
              type="submit"
              disabled={loading}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent-blue)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              <CornerDownLeft size={12} />
              <span>{t('发送', 'Run')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X size={15} />
          </button>
        </form>

        {/* Context Snippet Preview */}
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/55 px-3.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
          {context.selectedText.trim() ? (
            <span className="block truncate">
              {t('已选文本：', 'Selected: ')}
              <span className="text-[var(--text-primary)]">“{context.selectedText.trim().slice(0, 120)}”</span>
            </span>
          ) : (
            <span className="block truncate">
              {t('上下文：当前页面《', 'Context: current page “')}
              {context.pageTitle || 'Untitled'}
              {t('》', '”')}
            </span>
          )}
        </div>

        {/* Preset Action Pills */}
        <div className="flex flex-wrap gap-1.5 px-3.5 py-2.5">
          {PRESET_ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={loading}
              onClick={() => void runPrompt(action.prompt)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-blue)]/50 hover:bg-[var(--bg-hover)] disabled:opacity-45"
            >
              {t(action.zh, action.en)}
            </button>
          ))}
        </div>

        {/* Loading / Error / Result Area */}
        {loading && (
          <div className="border-t border-[var(--border-subtle)] px-4 py-5 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-2">
              <Sparkles size={13} className="animate-spin text-[var(--accent-blue)]" />
              {t('AI 正在思考生成中…', 'AI is generating…')}
            </span>
          </div>
        )}

        {error && !loading && (
          <div className="border-t border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--accent-red)]">
            {error}
          </div>
        )}

        {result && !loading && (
          <div className="border-t border-[var(--border-subtle)]">
            <div className="topia-scroller max-h-[280px] overflow-y-auto px-4 py-3 selectable-text">
              <AiMarkdown content={result} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {context.blockId && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => void handleReplace()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-blue)] px-3 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <Replace size={12} />
                    <span>{t('替换当前块', 'Replace block')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleInsert()}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                    context.blockId
                      ? 'border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      : 'bg-[var(--accent-blue)] text-white hover:opacity-90'
                  }`}
                >
                  <ArrowDownToLine size={12} />
                  <span>{t('插入到下方', 'Insert below')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  <span>{copied ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
                </button>
                <button
                  type="button"
                  disabled={!lastPrompt || loading}
                  onClick={() => void runPrompt(lastPrompt)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw size={12} />
                  <span>{t('重试', 'Retry')}</span>
                </button>
              </div>
              {modelName && (
                <span className="font-mono text-[10.5px] text-[var(--text-muted)]">{modelName}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
