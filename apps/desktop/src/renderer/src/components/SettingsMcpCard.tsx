import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Database, FileEdit, Lock, Plug, Search, ShieldCheck } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { McpSetupInfo } from '../../../shared/ipc'

type McpClientId = 'claude' | 'cursor' | 'antigravity' | 'codex' | 'generic'

const CLIENTS: readonly { id: McpClientId; label: string }[] = [
  { id: 'claude', label: 'Claude Desktop' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'codex', label: 'Codex CLI' },
  { id: 'generic', label: 'Generic JSON' }
]

function configFileHint(client: McpClientId, platform: string): string {
  const isWin = platform === 'win32'
  switch (client) {
    case 'claude':
      return isWin
        ? '%APPDATA%\\Claude\\claude_desktop_config.json'
        : '~/Library/Application Support/Claude/claude_desktop_config.json'
    case 'cursor':
      return '~/.cursor/mcp.json'
    case 'antigravity':
      return '~/.gemini/antigravity/mcp_config.json'
    case 'codex':
      return '~/.codex/config.toml'
    default:
      return 'mcp.json'
  }
}

function escapeTomlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function buildConfigSnippet(client: McpClientId, info: McpSetupInfo, readOnly: boolean): string {
  const env: Record<string, string> = {
    TOPIA_WORKSPACE_DIR: info.workspaceDir
  }
  if (readOnly) {
    env.TOPIA_MCP_READONLY = '1'
  }

  if (client === 'codex') {
    const lines = [
      '[mcp_servers.topia]',
      'command = "node"',
      `args = ["${escapeTomlString(info.mcpEntryPath)}"]`,
      '',
      '[mcp_servers.topia.env]',
      `TOPIA_WORKSPACE_DIR = "${escapeTomlString(info.workspaceDir)}"`
    ]
    if (readOnly) {
      lines.push('TOPIA_MCP_READONLY = "1"')
    }
    return lines.join('\n')
  }

  return JSON.stringify(
    {
      mcpServers: {
        topia: {
          command: 'node',
          args: [info.mcpEntryPath],
          env
        }
      }
    },
    null,
    2
  )
}

export function SettingsMcpCard() {
  const t = useUiText()
  const [info, setInfo] = useState<McpSetupInfo | null>(null)
  const [client, setClient] = useState<McpClientId>('claude')
  const [readOnly, setReadOnly] = useState(false)
  const [copiedConfig, setCopiedConfig] = useState(false)
  const [copiedPath, setCopiedPath] = useState(false)

  useEffect(() => {
    void window.topia.getMcpSetupInfo().then(setInfo).catch(() => {})
  }, [])

  const snippet = useMemo(() => {
    if (!info) return ''
    return buildConfigSnippet(client, info, readOnly)
  }, [client, info, readOnly])

  const fileHint = info ? configFileHint(client, info.platform) : ''

  function handleCopyConfig() {
    if (!snippet) return
    void navigator.clipboard.writeText(snippet).then(() => {
      setCopiedConfig(true)
      setTimeout(() => setCopiedConfig(false), 1800)
    })
  }

  function handleCopyWorkspace() {
    if (!info?.workspaceDir) return
    void navigator.clipboard.writeText(info.workspaceDir).then(() => {
      setCopiedPath(true)
      setTimeout(() => setCopiedPath(false), 1500)
    })
  }

  return (
    <div className="space-y-4" data-settings-mcp="">
      {/* Status & Active Workspace */}
      <div className="ln-settings-storage space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Plug size={15} className="text-[var(--accent-blue)]" aria-hidden />
            <span>{t('本地 MCP 服务接入', 'Local MCP Server')}</span>
          </div>
          {info && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                info.mcpBuilt
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${info.mcpBuilt ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden
              />
              {info.mcpBuilt ? t('服务已就绪', 'Ready') : t('需先编译 MCP', 'Build required')}
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          {t(
            '通过标准 Model Context Protocol (MCP)，让外部 AI 客户端（Claude Desktop、Cursor、Codex、Antigravity 等）安全读写当前工作区。',
            'Connect external AI clients (Claude Desktop, Cursor, Codex, Antigravity) to your current workspace over standard Model Context Protocol (MCP).'
          )}
        </p>

        {info && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs">
            <div className="min-w-0">
              <div className="text-[10.5px] text-[var(--text-muted)]">{t('当前工作区目录', 'Active workspace')}</div>
              <div className="truncate font-mono text-[11.5px] text-[var(--text-primary)]">{info.workspaceDir}</div>
            </div>
            <button
              type="button"
              onClick={handleCopyWorkspace}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {copiedPath ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
              <span>{copiedPath ? t('已复制', 'Copied') : t('复制路径', 'Copy')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Permission Mode */}
      <div className="space-y-1.5">
        <div className="text-sm font-medium">{t('访问权限', 'Access permission')}</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setReadOnly(false)}
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
              !readOnly
                ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/8 text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <FileEdit size={14} className={`mt-0.5 shrink-0 ${!readOnly ? 'text-[var(--accent-blue)]' : ''}`} />
            <div>
              <div className="text-xs font-semibold">{t('读写模式（推荐）', 'Read & Write')}</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {t('可搜索、新建/编辑页面与数据库', 'Search, read, create & edit notes')}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setReadOnly(true)}
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
              readOnly
                ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/8 text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Lock size={14} className={`mt-0.5 shrink-0 ${readOnly ? 'text-[var(--accent-blue)]' : ''}`} />
            <div>
              <div className="text-xs font-semibold">{t('只读模式', 'Read-only')}</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {t('仅允许检索与读取，禁止修改', 'Search & read only, blocks writes')}
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Client Selector + Config Block */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">{t('选择客户端并一键复制配置', 'Select client & copy config')}</span>
          <button
            type="button"
            disabled={!snippet}
            onClick={handleCopyConfig}
            className="ln-settings-button ln-settings-button-primary"
          >
            {copiedConfig ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedConfig ? t('已复制配置', 'Copied!') : t('一键复制配置', 'Copy config')}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CLIENTS.map((item) => {
            const active = client === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setClient(item.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                    : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        {fileHint && (
          <div className="text-[11px] text-[var(--text-muted)]">
            {t('配置文件位置：', 'Config file: ')}
            <code className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[var(--text-secondary)]">
              {fileHint}
            </code>
          </div>
        )}

        <pre className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)] selectable-text">
          <code>{snippet || t('正在读取路径…', 'Loading workspace path…')}</code>
        </pre>
      </div>

      {/* Capabilities & Safety Footer */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5">
          <Search size={11} className="text-[var(--accent-blue)]" />
          {t('全文检索与读页面', 'Search & read pages')}
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 ${
            readOnly ? 'line-through opacity-45' : ''
          }`}
        >
          <FileEdit size={11} className="text-[var(--accent-blue)]" />
          {t('新建与编辑笔记', 'Create & edit notes')}
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 ${
            readOnly ? 'line-through opacity-45' : ''
          }`}
        >
          <Database size={11} className="text-[var(--accent-blue)]" />
          {t('读写多维表格', 'Query & update databases')}
        </span>
      </div>

      <p className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--accent-blue)]" aria-hidden />
        <span>
          {t(
            '安全可控：MCP 服务完全运行在你的本机，所有外部 AI 的修改都会自动记入页面历史版本，随时可一键回退。',
            'Safe & local: the MCP server runs strictly on your device, and every AI edit is recorded in Page History so you can restore anytime.'
          )}
        </span>
      </p>
    </div>
  )
}
