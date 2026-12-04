import { useEffect, useRef, useState } from 'react'
import { Archive, Download, FolderOpen, Upload } from 'lucide-react'
import type { TransactionRecord } from '@topia/core'
import { useUiText, type UiText } from '@topia/core/ui-language'
import { formatClock, formatDate, type DatePreferences } from '@topia/database'

type DataAction = 'import' | 'export' | 'backup'
type DataResult = { message: string; openPath?: string; warnings?: string[] }

async function perform(action: DataAction, t: UiText): Promise<DataResult | undefined> {
  const api = window.topia
  if (action === 'import') {
    const { canceled, report } = await api.importWorkspaceFolder()
    if (canceled || !report) return
    return {
      message: t(
        `导入完成，共 ${report.pagesImported} 页、${report.databasesImported} 个数据库、${report.rowsImported} 条记录和 ${report.assetsImported} 个附件。`,
        `Imported ${report.pagesImported} pages, ${report.databasesImported} databases, ${report.rowsImported} records, and ${report.assetsImported} attachments.`
      ),
      warnings: report.warnings
    }
  }
  if (action === 'export') {
    const { canceled, result } = await api.exportWorkspaceMarkdown()
    if (canceled || !result) return
    return {
      message: t(`已导出 ${result.pagesExported} 页和 ${result.assetsExported} 个附件。`,
        `Exported ${result.pagesExported} pages and ${result.assetsExported} attachments.`),
      openPath: result.outputDir
    }
  }
  const { backupDir } = await api.createBackup()
  return { message: t('已创建工作区备份。', 'Workspace backup created.'), openPath: backupDir }
}

export function SettingsData() {
  const t = useUiText()
  const actions = [
    { id: 'import', title: t('导入 Markdown / CSV', 'Import Markdown / CSV'), button: t('选择目录', 'Choose folder'), description: t('读取目录中的 Markdown 文档和 CSV 表格', 'Read Markdown documents and CSV tables from a folder'), icon: Upload },
    { id: 'export', title: t('导出 Markdown', 'Export Markdown'), button: t('导出', 'Export'), description: t('将工作区页面和附件导出到目录', 'Export workspace pages and attachments to a folder'), icon: Download },
    { id: 'backup', title: t('本地备份', 'Local backup'), button: t('创建备份', 'Create backup'), description: t('创建包含数据库和附件的本地快照', 'Save a local snapshot of the database and attachments'), icon: Archive }
  ] as const
  const [status, setStatus] = useState<DataResult>()
  const [busy, setBusy] = useState<DataAction>()
  const active = useRef(false)
  const [error, setError] = useState('')

  async function run(action: DataAction) {
    if (active.current) return
    active.current = true
    setBusy(action)
    setStatus(undefined)
    setError('')
    try { setStatus(await perform(action, t)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { active.current = false; setBusy(undefined) }
  }

  return <div>
    <div className="ln-settings-list">
    {actions.map(({ id, title, button, description, icon: Icon }) => <div key={id} className="ln-settings-data-row">
      <span className="ln-settings-data-icon"><Icon size={16} strokeWidth={1.7} aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{description}</p>
      </div>
      <button type="button" data-settings-action={id} disabled={Boolean(busy)} onClick={() => void run(id)}
        className="ln-settings-button">{busy === id ? t('处理中…', 'Working…') : button}</button>
    </div>)}
    </div>
    {error && <p role="alert" className="ln-settings-feedback">{error}</p>}
    {status && <div className="mt-3 rounded-lg bg-[var(--bg-sidebar)] p-3 text-sm">
      <div role="status" className="flex flex-wrap items-center justify-between gap-2">
        <span>{status.message}</span>
        {status.openPath && <button type="button" className="ln-settings-button" onClick={() => {
          void window.topia.openLocalPath(status.openPath!).then(opened => {
            if (!opened) setError(t('无法打开目录。', 'Could not open the folder.'))
          }).catch(cause => setError(String(cause)))
        }}><FolderOpen size={14} aria-hidden />{t('打开目录', 'Open folder')}</button>}
      </div>
      {Boolean(status.warnings?.length) && <details className="mt-2 text-xs text-[var(--text-secondary)]">
        <summary>{t(`查看 ${status.warnings?.length} 条导入提示`, `View ${status.warnings?.length} import messages`)}</summary>
        <ul className="mt-1 list-disc space-y-1 pl-4">{status.warnings?.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
      </details>}
    </div>}
  </div>
}

export function WorkspaceActivity({ dates }: { dates: DatePreferences }) {
  const t = useUiText()
  const [recent, setRecent] = useState<TransactionRecord[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void window.topia.getRecentTransactions(15).then(records => {
      if (active) setRecent(records)
    }).catch(cause => { if (active) setError(String(cause)) })
    return () => { active = false }
  }, [])

  if (error) return <p role="alert" className="text-sm text-[var(--accent-red)]">{error}</p>
  if (!recent?.length) return <p role="status" className="text-sm text-[var(--text-secondary)]">
    {recent ? t('暂无活动记录', 'No activity yet') : t('正在读取活动记录…', 'Loading activity…')}
  </p>

  return <ul className="ln-settings-list">
    {recent.map(tx => {
      const when = new Date(tx.timestamp)
      return <li key={tx.id} className="ln-settings-activity text-sm">
        <div>
          <div className="font-medium">{tx.label || t('内容变更', 'Content change')}</div>
          <div className="text-xs text-[var(--text-secondary)]">{t(`${tx.operations.length} 项操作`, `${tx.operations.length} operations`)} · {tx.author}</div>
        </div>
        <time dateTime={when.toISOString()} className="text-xs tabular-nums text-[var(--text-secondary)]">
          {formatDate(when, dates.dateFormat)} {formatClock(when, dates.hourCycle)}
        </time>
      </li>
    })}
  </ul>
}
