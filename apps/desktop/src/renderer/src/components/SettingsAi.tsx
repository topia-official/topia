import { useEffect, useMemo, useState } from 'react'
import { Check, CheckCircle2, Eye, EyeOff, Plus, RefreshCw, Search, ShieldCheck, X, XCircle } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { AiConfig, AiProviderPreset } from '../../../shared/ipc'
import { AiVendorIcon } from './AiVendorIcon'
import { SettingsMcpCard } from './SettingsMcpCard'

interface PresetMeta {
  id: AiProviderPreset
  zh: string
  en: string
  baseUrl: string
  model: string
  models: string[]
  needsKey: boolean
}

const PRESETS: readonly PresetMeta[] = [
  {
    id: 'deepseek',
    zh: 'DeepSeek',
    en: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    needsKey: true
  },
  {
    id: 'openai',
    zh: 'OpenAI',
    en: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
    needsKey: true
  },
  {
    id: 'siliconflow',
    zh: '硅基流动',
    en: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
    models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1'],
    needsKey: true
  },
  {
    id: 'ollama',
    zh: '本地 Ollama',
    en: 'Local Ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    models: ['qwen2.5:7b', 'deepseek-r1:8b', 'llama3.2:latest'],
    needsKey: false
  },
  { id: 'custom', zh: '自定义', en: 'Custom', baseUrl: '', model: '', models: [], needsKey: true }
]

const fieldClass = 'ln-settings-field selectable-text block w-full'

export function SettingsAi({
  busy,
  onRun
}: {
  busy: boolean
  onRun: (work: () => Promise<void>, message?: string) => Promise<void>
}) {
  const t = useUiText()
  const [section, setSection] = useState<'models' | 'mcp'>('models')
  const [config, setConfig] = useState<AiConfig>({
    enabled: false,
    preset: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    reasoningEffort: 'medium',
    contextWindow: 64_000
  })
  const [showKey, setShowKey] = useState(false)
  const [newModelInput, setNewModelInput] = useState('')
  const [fetchingModels, setFetchingModels] = useState(false)
  const [remoteModels, setRemoteModels] = useState<string[] | null>(null)
  const [remoteSearch, setRemoteSearch] = useState('')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    void window.topia.getAiConfig().then(setConfig).catch(() => {})
  }, [])

  function selectPreset(preset: PresetMeta) {
    setTestResult(null)
    setRemoteModels(null)
    setRemoteSearch('')
    setConfig((prev) => {
      if (prev.preset === preset.id) return prev
      const nextProviders = {
        ...(prev.providers ?? {}),
        [prev.preset]: {
          baseUrl: prev.baseUrl,
          apiKey: prev.apiKey,
          model: prev.model,
          models: prev.models && prev.models.length > 0 ? prev.models : prev.model ? [prev.model] : []
        }
      }
      const savedTarget = nextProviders[preset.id]
      return {
        ...prev,
        preset: preset.id,
        providers: nextProviders,
        baseUrl: savedTarget?.baseUrl || preset.baseUrl,
        apiKey: savedTarget?.apiKey ?? '',
        model: savedTarget?.model || preset.model,
        models:
          savedTarget && savedTarget.models.length > 0 ? [...savedTarget.models] : [...preset.models]
      }
    })
  }

  async function handleFetchModels() {
    if (fetchingModels || !config.baseUrl.trim()) return
    setFetchingModels(true)
    setTestResult(null)
    try {
      const models = await window.topia.fetchAiModels(config)
      setRemoteModels(models)
      setRemoteSearch('')
    } catch (cause) {
      setTestResult({
        ok: false,
        message: cause instanceof Error ? cause.message : String(cause)
      })
    } finally {
      setFetchingModels(false)
    }
  }

  function handleToggleRemoteModel(modelId: string) {
    setConfig((prev) => {
      const current = prev.models && prev.models.length > 0 ? prev.models : prev.model ? [prev.model] : []
      const exists = current.includes(modelId)
      if (exists) {
        const nextList = current.filter((m) => m !== modelId)
        return {
          ...prev,
          models: nextList,
          model: prev.model === modelId ? nextList[0] ?? '' : prev.model
        }
      }
      const nextList = [...current, modelId]
      return {
        ...prev,
        models: nextList,
        model: prev.model || modelId
      }
    })
  }

  function handleAddModel() {
    const trimmed = newModelInput.trim()
    if (!trimmed) return
    setConfig((prev) => ({
      ...prev,
      model: prev.model || trimmed,
      models: Array.from(new Set([...(prev.models ?? []), trimmed]))
    }))
    setNewModelInput('')
  }

  function handleRemoveModel(target: string) {
    setConfig((prev) => {
      const nextList = (prev.models ?? []).filter((m) => m !== target)
      return {
        ...prev,
        models: nextList,
        model: prev.model === target ? nextList[0] ?? '' : prev.model
      }
    })
  }

  async function handleTest() {
    if (testing || !config.baseUrl.trim() || !config.model.trim()) return
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.topia.testAiConnection(config)
      setTestResult(res)
    } finally {
      setTesting(false)
    }
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault()
    void onRun(async () => {
      const saved = await window.topia.saveAiConfig({
        ...config,
        enabled: true
      })
      setConfig(saved)
      window.dispatchEvent(new CustomEvent('topia-ai-config-updated', { detail: saved }))
    }, t('已保存 AI 模型配置', 'AI model settings saved'))
  }

  const activePreset = PRESETS.find((p) => p.id === config.preset) ?? PRESETS[0]
  const modelList = config.models && config.models.length > 0 ? config.models : config.model ? [config.model] : []
  const filteredRemoteModels = useMemo(() => {
    if (!remoteModels) return []
    const q = remoteSearch.trim().toLowerCase()
    if (!q) return remoteModels
    return remoteModels.filter((m) => m.toLowerCase().includes(q))
  }, [remoteModels, remoteSearch])

  return (
    <div className="space-y-5" data-settings-ai="">
      {/* Sub-navigation: Built-in Models vs External AI (MCP) */}
      <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-1">
        <button
          type="button"
          onClick={() => setSection('models')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            section === 'models'
              ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('内置 AI 模型（BYOK）', 'Built-in AI (BYOK)')}
        </button>
        <button
          type="button"
          onClick={() => setSection('mcp')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
            section === 'mcp'
              ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('外部 AI 接入（MCP）', 'External AI (MCP)')}
        </button>
      </div>

      {section === 'mcp' ? (
        <SettingsMcpCard />
      ) : (
        <>
          {/* Presets */}
      <div className="space-y-2">
        <div className="text-sm font-medium">{t('模型服务预设', 'Provider preset')}</div>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => {
            const active = config.preset === preset.id
            const hasSavedKey =
              preset.id === config.preset
                ? Boolean(config.apiKey.trim())
                : Boolean(config.providers?.[preset.id]?.apiKey?.trim())
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                    : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {hasSavedKey && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />}
                <span>{t(preset.zh, preset.en)}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Config Form */}
      <form onSubmit={handleSave} className="space-y-3.5">
        <label className="block space-y-1.5 text-sm font-medium">
          <span>{t('API Base URL（兼容 OpenAI 接口）', 'API Base URL (OpenAI-compatible)')}</span>
          <input
            type="url"
            required
            disabled={busy}
            value={config.baseUrl}
            onChange={(e) => {
              setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))
              setTestResult(null)
            }}
            placeholder="https://api.deepseek.com/v1"
            className={`${fieldClass} font-mono text-xs`}
          />
        </label>

        <label className="block space-y-1.5 text-sm font-medium">
          <span>
            {t('API Key', 'API Key')}
            {!activePreset.needsKey && (
              <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                {t('（本地 Ollama 可留空）', '(optional for local Ollama)')}
              </span>
            )}
          </span>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              disabled={busy}
              value={config.apiKey}
              onChange={(e) => {
                setConfig((prev) => ({ ...prev, apiKey: e.target.value }))
                setTestResult(null)
              }}
              placeholder={activePreset.needsKey ? 'sk-...' : t('本地模型无需填写', 'Not required for local Ollama')}
              className={`${fieldClass} pr-9 font-mono text-xs`}
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? t('隐藏密钥', 'Hide key') : t('显示密钥', 'Show key')}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </label>

        {/* Active Model & Switchable Model List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{t('默认模型与可切换列表', 'Default & switchable models')}</span>
            <button
              type="button"
              disabled={busy || fetchingModels || !config.baseUrl.trim()}
              onClick={() => void handleFetchModels()}
              className="ln-settings-button"
            >
              <RefreshCw size={12} className={fetchingModels ? 'animate-spin' : ''} aria-hidden />
              {fetchingModels ? t('查询中…', 'Loading…') : t('查看可用模型', 'Browse models')}
            </button>
          </div>

          <input
            type="text"
            required
            disabled={busy}
            value={config.model}
            onChange={(e) => {
              setConfig((prev) => ({ ...prev, model: e.target.value }))
              setTestResult(null)
            }}
            placeholder="deepseek-chat"
            className={`${fieldClass} font-mono text-xs`}
          />

          {modelList.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {modelList.map((m) => {
                const isSelected = config.model === m
                return (
                  <span
                    key={m}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                      isSelected
                        ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <AiVendorIcon model={m} baseUrl={config.baseUrl} size={12} />
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, model: m }))}
                      className="hover:text-[var(--text-primary)]"
                    >
                      {m}
                    </button>
                    {modelList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveModel(m)}
                        aria-label={`Remove ${m}`}
                        className="opacity-60 hover:opacity-100"
                      >
                        <X size={10} />
                      </button>
                    )}
                  </span>
                )
              })}
            </div>
          )}

          {/* Available Remote Models Picker */}
          {remoteModels && (
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-sidebar)]/70 p-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search
                    size={12}
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={remoteSearch}
                    onChange={(e) => setRemoteSearch(e.target.value)}
                    placeholder={t(`搜索 API 可用模型（共 ${remoteModels.length} 个）…`, `Filter ${remoteModels.length} available models…`)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1 pr-2.5 pl-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setRemoteModels(null)}
                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  title={t('收起列表', 'Close list')}
                >
                  <X size={13} />
                </button>
              </div>

              <div className="max-h-[190px] space-y-1 overflow-y-auto pr-0.5">
                {filteredRemoteModels.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-muted)]">
                    {t('没有匹配的模型', 'No matching models')}
                  </div>
                ) : (
                  filteredRemoteModels.map((m) => {
                    const added = modelList.includes(m)
                    return (
                      <div
                        key={m}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <AiVendorIcon model={m} baseUrl={config.baseUrl} size={14} />
                          <span className="truncate font-mono text-[11.5px] text-[var(--text-primary)]">{m}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleRemoteModel(m)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            added
                              ? 'border-[var(--accent-blue)]/40 bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {added ? <Check size={11} /> : <Plus size={11} />}
                          <span>{added ? t('已添加', 'Added') : t('添加', 'Add')}</span>
                        </button>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newModelInput}
              onChange={(e) => setNewModelInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddModel()
                }
              }}
              placeholder={t('添加更多可切换模型 ID（如 deepseek-reasoner）', 'Add model ID for sidebar switcher…')}
              className="ln-settings-field min-w-0 flex-1 font-mono text-xs"
            />
            <button type="button" onClick={handleAddModel} className="ln-settings-button">
              <Plus size={12} aria-hidden />
              {t('添加', 'Add')}
            </button>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ln-settings-button"
              disabled={busy || testing || !config.baseUrl.trim() || !config.model.trim()}
              onClick={() => void handleTest()}
            >
              {testing ? t('正在测试连接…', 'Testing…') : t('测试连接', 'Test connection')}
            </button>
            {testResult && (
              <span
                className={`inline-flex items-center gap-1 text-xs ${
                  testResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--accent-red)]'
                }`}
              >
                {testResult.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                <span>{testResult.message}</span>
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={busy || !config.baseUrl.trim() || !config.model.trim()}
            className="ln-settings-button ln-settings-button-primary"
          >
            {t('保存配置', 'Save')}
          </button>
        </div>
      </form>

      {/* Privacy Notice */}
      <p className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--accent-blue)]" aria-hidden />
        <span>
          {t(
            '隐私保障：API Key 仅以私有权限保存在本机，AI 请求由桌面端直连你指定的服务商或本机 Ollama，不经过任何第三方中转服务器。',
            'Privacy first: your API key stays locally on this device (0600 permissions) and requests go directly to your configured endpoint or local Ollama.'
          )}
        </span>
      </p>
        </>
      )}
    </div>
  )
}
