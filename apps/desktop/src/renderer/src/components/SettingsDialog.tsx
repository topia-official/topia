import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Archive, CalendarDays, Check, ChevronDown, Flower2, Globe, FolderOpen, Info, Keyboard, Monitor, Moon, PanelLeft, Puzzle, Search, Settings2, Sparkles, Sun, UserRound, X } from 'lucide-react'
import type { SpaceRecord } from '@topia/core'
import { MEDIA_FILE_ACCEPT } from '@topia/core/shared'
import { useUiText, type UiLanguage } from '@topia/core/ui-language'
import { formatClock, formatDate } from '@topia/database'
import { attachDialogLightDismissFallback } from '../utils/dialog-fallback'
import type { DesktopSettings, LocalProfile } from '../utils/desktop-settings'
import { uploadIconImage } from '../utils/upload-icon-image'
import type { ThemePreference } from '../utils/theme'
import type { SetSidebarSections, SidebarSectionState } from './SidebarSections'
import { SettingsData } from './SettingsData'
import { WorkspaceAvatar } from './WorkspaceAvatar'
import { WorkspaceCloudSyncCard } from './WorkspaceCloudSyncCard'
import { CssSnippetsSettingsSection } from './CssSnippetsHost'
import { SettingsSharing } from './SettingsSharing'
import { SettingsAi } from './SettingsAi'
import { SettingsAbout } from './SettingsAbout'
import { SettingsPlugins } from './SettingsPlugins'
import {
  saveWorkspacePageStyle,
  useWorkspacePageStyle,
  type WorkspacePageStyle
} from '../utils/workspace-style'
import './settings.css'

const sections = [
  { id: 'profile', title: '个人资料', english: 'Profile', icon: UserRound, search: '用户 头像 显示名称 nickname avatar account name' },
  { id: 'preferences', title: '应用偏好', english: 'Preferences', icon: Settings2, search: '语言 主题 桃源 深色 浅色 界面风格 柔和 经典 界面对比度 高对比度 日期格式 时间格式 周起始日 css snippet 代码片段 插件 language theme topia appearance interface style soft classic contrast week date clock locale' },
  { id: 'ai', title: 'AI 模型', english: 'AI', icon: Sparkles, search: 'ai llm deepseek openai ollama api key 模型 智能体 byok mcp' },
  { id: 'plugins', title: '第三方插件', english: 'Plugins', icon: Puzzle, search: '插件 扩展 第三方 安全模式 plugin extension community safe mode' },
  { id: 'workspace', title: '工作区', english: 'Workspace', icon: FolderOpen, search: '工作区名称 工作区头像 重命名 本地工作区目录 路径 存储 icon storage path' },
  { id: 'sidebar', title: '侧栏', english: 'Sidebar', icon: PanelLeft, search: '折叠 收藏 固定视图 private favorites groups' },
  { id: 'sharing', title: '网页分享', english: 'Web sharing', icon: Globe, search: '发布 链接 服务地址 密钥 测试连接 published pages share publish key endpoint' },
  { id: 'data', title: '数据与备份', english: 'Data & backups', icon: Archive, search: '导入 导出 markdown 快照 import export backup snapshot' },
  { id: 'about', title: '关于与更新', english: 'About & Updates', icon: Info, search: '关于 版本 检查更新 升级 开源 github release version update about' },
  { id: 'shortcuts', title: '快捷键', english: 'Keyboard shortcuts', icon: Keyboard, search: '键盘 热键 shortcut hotkey' }
] as const

type Section = typeof sections[number]['id']
const sectionGroups: readonly { title: string; english: string; ids: readonly Section[] }[] = [
  { title: '个人', english: 'Personal', ids: ['profile', 'preferences', 'ai', 'plugins'] },
  { title: '工作区管理', english: 'Workspace tools', ids: ['workspace', 'sidebar', 'sharing', 'data'] },
  { title: '帮助', english: 'Help', ids: ['about', 'shortcuts'] }
]

interface SettingsDialogProps {
  initialSection?: Section
  open: boolean
  space?: SpaceRecord
  workspacePath: string
  theme: ThemePreference
  settings: DesktopSettings
  sidebarSections: SidebarSectionState
  onChangeTheme: (pref: ThemePreference) => void
  onSaveSettings: (next: DesktopSettings) => Promise<void>
  onRenameWorkspace: (id: string, name: string) => Promise<void>
  setSidebarSections: SetSidebarSections
  onClose: () => void
}

const fieldClass = 'ln-settings-field selectable-text'

function SettingRow({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return <label className="ln-settings-row">
    <span className="ln-settings-row-label">
      <span>{label}</span>
      {description && <small>{description}</small>}
    </span>
    <span className="ln-settings-select">
      {children}
      <ChevronDown size={13} aria-hidden />
    </span>
  </label>
}

function ThemeChoices({ theme, onChange }: { theme: ThemePreference; onChange: (next: ThemePreference) => void }) {
  const t = useUiText()
  const options = [
    { id: 'topia', label: t('桃源', 'Topia'), icon: Flower2 },
    { id: 'system', label: t('跟随系统', 'System'), icon: Monitor },
    { id: 'light', label: t('浅色', 'Light'), icon: Sun },
    { id: 'dark', label: t('深色', 'Dark'), icon: Moon }
  ] as const
  return <fieldset className="ln-settings-themes">
    <legend>{t('主题', 'Theme')}</legend>
    <div className="ln-settings-theme-options">
      {options.map(({ id, label, icon: Icon }) => <label key={id} className="ln-settings-theme-choice"
        data-settings-theme={id} data-selected={theme === id || undefined}>
        <input className="sr-only" type="radio" name="desktop-theme" value={id} checked={theme === id}
          onChange={() => onChange(id)} />
        <span aria-hidden className="ln-settings-theme-preview">
          <span />
          <span><i /><i /><i /></span>
        </span>
        <span className="ln-settings-theme-label">
          <Icon size={13} aria-hidden /> {label}
          {theme === id && <Check size={13} className="ln-settings-theme-check" aria-hidden />}
        </span>
      </label>)}
    </div>
  </fieldset>
}

function Avatar({ profile, size }: { profile: LocalProfile; size: string }) {
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--bg-badge)] font-semibold ${size}`}>
    {profile.avatar ? <img src={profile.avatar} alt="" className="size-full object-cover" /> :
      Array.from(profile.name)[0] ?? <UserRound size="50%" aria-hidden />}
  </span>
}

function ProfileForm({ profile, busy, onSave }: {
  profile: LocalProfile
  busy: boolean
  onSave: (profile: LocalProfile, photo?: File) => void
}) {
  const t = useUiText()
  const [name, setName] = useState(profile.name)
  const [avatar, setAvatar] = useState(profile.avatar)
  const [photo, setPhoto] = useState<File>()
  const [preview, setPreview] = useState<string>()
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!photo) { setPreview(undefined); return }
    const url = URL.createObjectURL(photo)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])
  return <form className="ln-settings-form" onSubmit={event => { event.preventDefault(); onSave({ name: name.trim(), avatar }, photo) }}>
    <div className="ln-settings-profile">
      <Avatar profile={{ name: name.trim(), avatar: preview ?? avatar }} size="size-16 text-2xl" />
      <div className="min-w-0 flex-1">
        <div className="mb-2 truncate text-sm font-medium">{photo?.name ?? t('头像', 'Profile picture')}</div>
        <input ref={picker} type="file" aria-label={t('选择头像文件', 'Choose a profile picture')} accept={MEDIA_FILE_ACCEPT.image} hidden
          onChange={event => {
            const next = event.target.files?.[0]
            if (next) setPhoto(next)
            event.target.value = ''
          }} />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="ln-settings-button" disabled={busy} onClick={() => picker.current?.click()}>{t('选择图片', 'Choose image')}</button>
          {(photo || avatar) && <button type="button" className="ln-settings-button ln-settings-button-quiet" disabled={busy}
            onClick={() => { setPhoto(undefined); setAvatar(undefined) }}>{t('移除头像', 'Remove picture')}</button>}
        </div>
      </div>
    </div>
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{t('显示名称', 'Display name')}</span>
      <input type="text" value={name} maxLength={80} disabled={busy} onChange={event => setName(event.target.value)}
        className={fieldClass + ' block w-full max-w-sm'} placeholder={t('本地用户', 'Local user')} />
    </label>
    <button type="submit" className="ln-settings-button ln-settings-button-primary" disabled={busy || (name.trim() === profile.name && avatar === profile.avatar && !photo)}>
      {t('保存资料', 'Save profile')}
    </button>
  </form>
}

function Shortcuts({ version }: { version: string }) {
  const t = useUiText()
  const mod = window.topia.platform === 'darwin' ? '⌘' : 'Ctrl + '
  const shift = window.topia.platform === 'darwin' ? '⇧' : 'Shift + '
  const commands = [
    [t('打开设置', 'Open settings'), mod + ','], [t('快速搜索', 'Quick search'), mod + 'K'], [t('在当前页查找', 'Find on page'), mod + 'F'],
    [t('新建页面', 'New page'), mod + 'N'], [t('新建标签页', 'New tab'), mod + 'T'], [t('关闭标签页', 'Close tab'), mod + 'W'],
    [t('重新打开已关闭标签页', 'Reopen closed tab'), mod + shift + 'T'],
    [t('显示或隐藏侧栏', 'Toggle sidebar'), mod + '\\'],
    [t('撤销', 'Undo'), mod + 'Z'], [t('重做', 'Redo'), mod + shift + 'Z'], [t('插入块', 'Insert block'), '/'], [t('插入表情', 'Insert emoji'), '/emoji']
  ]
  return <>
    <dl className="ln-settings-list">{commands.map(([label, key]) => <div key={label} className="ln-settings-shortcut">
      <dt className="text-sm">{label}</dt>
      <dd><kbd>{key}</kbd></dd>
    </div>)}</dl>
    {version && <p className="mt-4 text-xs text-[var(--text-secondary)]">{t('桃源', 'Topia')} {version}</p>}
  </>
}

export function SettingsDialog(props: SettingsDialogProps) {
  const t = useUiText()
  const workspaceStyle = useWorkspacePageStyle()
  const updateWorkspaceStyle = (patch: Partial<WorkspacePageStyle>) =>
    void save(async () => {
      await saveWorkspacePageStyle(patch, workspaceStyle)
    }, t('已更新全局页面排版', 'Global page typography updated'))
  const { open, space, workspacePath, theme, settings, sidebarSections, onChangeTheme, onSaveSettings,
    onRenameWorkspace, setSidebarSections, onClose } = props
  const dialogRef = useRef<HTMLDialogElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const saving = useRef(false)
  const [selected, setSelected] = useState<Section>('preferences')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState('')
  const terms = query.trim().toLowerCase().split(/\s+/)
  const matches = sections.filter(section => terms.every(term => (`${section.title} ${section.english} ${section.search}`).toLowerCase().includes(term)))
  const current = matches.find(section => section.id === selected) ?? matches[0]
  const section = current?.id

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog) return attachDialogLightDismissFallback(dialog)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!open) {
      if (dialog.open) dialog.close()
      setQuery('')
      setStatus(undefined)
      return
    }
    if (props.initialSection) { setSelected(props.initialSection); setQuery('') }
    if (!dialog.open) dialog.showModal()
    searchRef.current?.focus({ preventScroll: true })
    void window.topia.getAppVersion?.().then(setVersion).catch(() => {})
  }, [open, props.initialSection])

  useEffect(() => { scroller.current?.scrollTo(0, 0) }, [section])

  async function save(work: () => Promise<void>, message?: string) {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setStatus(undefined)
    try {
      await work()
      if (message) setStatus({ text: message })
    } catch (cause) {
      setStatus({ text: cause instanceof Error ? cause.message : String(cause), error: true })
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  function navigate(id: Section) {
    setSelected(id)
    setStatus(undefined)
    setQuery('')
  }

  function clearSearch() {
    setQuery('')
    setStatus(undefined)
    searchRef.current?.focus({ preventScroll: true })
  }

  function saveDates(patch: Partial<DesktopSettings['dates']>) {
    void save(() => onSaveSettings({ ...settings, dates: { ...settings.dates, ...patch } }))
  }

  const now = new Date()
  return <dialog ref={dialogRef} data-desktop-settings="" {...({ closedby: 'any' } as Record<string, string>)}
    aria-labelledby={titleId} onClose={onClose} className="topia-dialog ln-settings-dialog">
    {open && <div className="ln-settings-layout">
      <aside className="ln-settings-nav">
        <div className="ln-settings-nav-title">{t('设置', 'Settings')}</div>
        <div className="ln-settings-search">
          <Search size={14} aria-hidden className="shrink-0" />
          <input ref={searchRef} type="search" data-settings-search="" aria-label={t('搜索设置', 'Search settings')}
            placeholder={t('搜索设置…', 'Search settings…')} value={query}
            onChange={event => { setQuery(event.target.value); setStatus(undefined) }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                event.stopPropagation()
                clearSearch()
                return
              }
              if (event.key === 'Enter' && current && query.trim()) { event.preventDefault(); navigate(current.id) }
            }}
            className="selectable-text" />
          {query && <button type="button" className="ln-settings-icon-button" onClick={clearSearch}
            aria-label={t('清除搜索', 'Clear search')}><X size={13} aria-hidden /></button>}
        </div>
        <div className="ln-settings-select ln-settings-compact-nav">
          <select aria-label={t('设置分类', 'Settings category')} className={fieldClass}
            value={section ?? ''} disabled={!section}
            onChange={event => {
              const next = matches.find(item => item.id === event.target.value)
              if (next) navigate(next.id)
            }}>
            {!section && <option value="">{t('无匹配项', 'No matches')}</option>}
            {matches.map(({ id, title, english }) => <option key={id} value={id}>{t(title, english)}</option>)}
          </select>
          <ChevronDown size={13} aria-hidden />
        </div>
        <nav aria-label={t('设置分类', 'Settings categories')} className="topia-scroller ln-settings-category-list">
          {sectionGroups.map(group => {
            const items = matches.filter(item => group.ids.includes(item.id))
            if (!items.length) return null
            return <div key={group.title} className="ln-settings-category" role="group" aria-label={t(group.title, group.english)}>
              {!query.trim() && <div aria-hidden className="ln-settings-category-title">{t(group.title, group.english)}</div>}
              {items.map(({ id, title, english, icon: Icon }) => <button key={id} type="button" data-settings-section={id}
                aria-current={id === section ? 'page' : undefined} onClick={() => navigate(id)}
                className="ln-settings-nav-item">
                <span className="ln-settings-nav-icon">
                  {id === 'profile' && settings.profile.avatar
                    ? <Avatar profile={settings.profile} size="size-4" />
                    : <Icon size={16} strokeWidth={1.7} aria-hidden />}
                </span>
                <span className="truncate">{t(title, english)}</span>
              </button>)}
            </div>
          })}
        </nav>
      </aside>
      <section className="ln-settings-main">
        <header className="ln-settings-header">
          <h2 id={titleId}>{current ? t(current.title, current.english) : t('设置', 'Settings')}</h2>
          <button type="button" aria-label={t('关闭设置弹窗', 'Close settings')} onClick={onClose}
            className="ln-settings-icon-button">
            <X size={18} aria-hidden />
          </button>
        </header>
        <div ref={scroller} className="topia-scroller ln-settings-scroll">
          <div className="ln-settings-content">
          {!section && <p role="status" className="ln-settings-empty">
            <Search size={22} aria-hidden /> {t('没有匹配的设置', 'No matching settings')}
          </p>}
          {section === 'profile' && <ProfileForm key={JSON.stringify(settings.profile)} profile={settings.profile} busy={busy}
            onSave={(profile, photo) => void save(async () => {
              const avatar = photo ? await uploadIconImage(photo) : profile.avatar
              await onSaveSettings({ ...settings, profile: { ...profile, avatar } })
            }, t('已保存个人资料', 'Profile saved'))} />}
          {section === 'preferences' && <div className="ln-settings-preferences">
            <section aria-label={t('外观与语言', 'Appearance and language')}>
              <ThemeChoices theme={theme} onChange={onChangeTheme} />
              <div className="ln-settings-list">
              <SettingRow label={t('界面风格', 'Interface style')} description={t('调整侧栏、顶栏与页头的外观', 'Changes the look of the sidebar, tabs, and page header')}>
                <select data-desktop-appearance-setting="" value={settings.appearance} disabled={busy} className={fieldClass}
                  onChange={e => void save(() => onSaveSettings({ ...settings, appearance: e.target.value as DesktopSettings['appearance'] }))}>
                  <option value="soft">{t('柔和', 'Soft')}</option><option value="classic">{t('经典', 'Classic')}</option>
                </select>
              </SettingRow>
              <SettingRow label={t('界面语言', 'Language')}>
                <select data-settings-language="" value={settings.language} disabled={busy} className={fieldClass}
                  onChange={e => void save(() => onSaveSettings({ ...settings, language: e.target.value as UiLanguage }))}>
                  <option value="default">{t('默认', 'Default')}</option>
                  <option value="zh-CN">简体中文</option><option value="en-US">English</option>
                </select>
              </SettingRow>
              <SettingRow label={t('界面对比度', 'Contrast')} description={t('提高辅助文字和边框的辨识度', 'Make secondary text and borders easier to see')}>
                <select value={settings.contrast} disabled={busy} className={fieldClass}
                  onChange={e => void save(() => onSaveSettings({ ...settings, contrast: e.target.value as DesktopSettings['contrast'] }))}>
                  <option value="system">{t('跟随系统', 'System')}</option><option value="standard">{t('标准', 'Standard')}</option><option value="more">{t('高对比度', 'High contrast')}</option>
                </select>
              </SettingRow>
              </div>
            </section>
            <section>
              <div className="ln-settings-group-heading">
                <h3>{t('日期和时间', 'Date and time')}</h3>
                <output aria-label={t('日期时间预览', 'Date and time preview')} className="ln-settings-date-preview">
                  <CalendarDays size={13} aria-hidden />
                  {formatDate(now, settings.dates.dateFormat)} {formatClock(now, settings.dates.hourCycle)}
                </output>
              </div>
              <div className="ln-settings-list">
                <SettingRow label={t('日期格式', 'Date format')}>
                  <select value={settings.dates.dateFormat} disabled={busy} className={fieldClass}
                    onChange={e => saveDates({ dateFormat: e.target.value as DesktopSettings['dates']['dateFormat'] })}>
                    <option value="friendly">{t('易读日期', 'Readable')}</option><option value="numeric">{t('简短日期', 'Short')}</option><option value="iso">YYYY-MM-DD</option>
                  </select>
                </SettingRow>
                <SettingRow label={t('时间格式', 'Time format')}>
                  <select value={settings.dates.hourCycle} disabled={busy} className={fieldClass}
                    onChange={e => saveDates({ hourCycle: e.target.value === '12' ? '12' : '24' })}>
                    <option value="24">{t('24 小时制', '24-hour')}</option><option value="12">{t('12 小时制', '12-hour')}</option>
                  </select>
                </SettingRow>
                <SettingRow label={t('默认周起始日', 'Default week start')} description={t('用于日期选择器和采用工作区默认值的日历视图', 'Used in date pickers and calendar views that follow the workspace default')}>
                  <select value={settings.dates.weekStart} disabled={busy} className={fieldClass}
                    onChange={e => saveDates({ weekStart: e.target.value === '1' ? 1 : 0 })}>
                    <option value={0}>{t('星期日', 'Sunday')}</option><option value={1}>{t('星期一', 'Monday')}</option>
                  </select>
                </SettingRow>
              </div>
            </section>
            <section className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
              <div>
                <h3 className="text-sm font-semibold">{t('全局页面排版', 'Global Page Typography')}</h3>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {t('统一控制当前工作区所有页面的字体、字号、版面宽度与大纲显示。', 'Controls font family, text size, page width, and outline across all pages in this workspace.')}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'default', label: t('默认无衬线', 'Default'), font: 'var(--font-sans)' },
                    { id: 'serif', label: t('衬线体', 'Serif'), font: 'var(--font-serif)' },
                    { id: 'mono', label: t('等宽字体', 'Mono'), font: 'var(--font-mono)' }
                  ] as const
                ).map((f) => {
                  const active = workspaceStyle.font === f.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      disabled={busy}
                      onClick={() => updateWorkspaceStyle({ font: f.id })}
                      className={`flex flex-col items-center rounded-xl border py-2.5 transition-colors ${
                        active
                          ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span style={{ fontFamily: f.font }} className="text-[20px] font-semibold">
                        Ag
                      </span>
                      <span className="mt-0.5 text-xs font-medium">{f.label}</span>
                    </button>
                  )
                })}
              </div>
              <div className="space-y-2.5 pt-1">
                <SettingRow
                  label={t('小号文字', 'Small text')}
                  description={t('适当缩小所有文档正文的基础字号以容纳更多信息', 'Use a more compact body font size across all pages')}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={workspaceStyle.smallText}
                    disabled={busy}
                    onClick={() => updateWorkspaceStyle({ smallText: !workspaceStyle.smallText })}
                    className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                      workspaceStyle.smallText
                        ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                        : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {workspaceStyle.smallText ? t('已开启', 'On') : t('已关闭', 'Off')}
                  </button>
                </SettingRow>
                <SettingRow
                  label={t('全宽页面', 'Full width')}
                  description={t('让所有文档页面的阅读与编辑区域更宽敞', 'Expand document reading & editing width across all pages')}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={workspaceStyle.fullWidth}
                    disabled={busy}
                    onClick={() => updateWorkspaceStyle({ fullWidth: !workspaceStyle.fullWidth })}
                    className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                      workspaceStyle.fullWidth
                        ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                        : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {workspaceStyle.fullWidth ? t('已开启', 'On') : t('已关闭', 'Off')}
                  </button>
                </SettingRow>
                <SettingRow
                  label={t('页面大纲', 'Page outline')}
                  description={t('在所有包含标题的页面右侧显示快速导航大纲', 'Show the floating heading outline on pages with headings')}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={workspaceStyle.showOutline}
                    disabled={busy}
                    onClick={() => updateWorkspaceStyle({ showOutline: !workspaceStyle.showOutline })}
                    className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                      workspaceStyle.showOutline
                        ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                        : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {workspaceStyle.showOutline ? t('已开启', 'On') : t('已关闭', 'Off')}
                  </button>
                </SettingRow>
              </div>
            </section>
            <CssSnippetsSettingsSection busy={busy} onRun={save} />
          </div>}
          {section === 'ai' && <SettingsAi busy={busy} onRun={save} />}
          {section === 'plugins' && <SettingsPlugins busy={busy} onRun={save} />}
          {section === 'workspace' && <div className="space-y-5">
            {space && <WorkspaceAvatar key={space.id} space={space} variant="settings" />}
            {space && <form key={space.id + space.name} className="flex flex-wrap items-end gap-2" onSubmit={event => {
              event.preventDefault()
              const name = new FormData(event.currentTarget).get('workspaceName')
              if (typeof name === 'string') void save(() => onRenameWorkspace(space.id, name), t('已保存工作区名称', 'Workspace name saved'))
            }}>
              <label className="min-w-40 flex-1 space-y-1.5 text-sm font-medium">
                <span>{t('工作区名称', 'Workspace name')}</span>
                <input name="workspaceName" defaultValue={space.name} maxLength={80} required disabled={busy} className={fieldClass + ' block w-full'} />
              </label>
              <button type="submit" className="ln-settings-button ln-settings-button-primary" disabled={busy}>{t('保存名称', 'Save name')}</button>
            </form>}
            <div className="ln-settings-storage">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{t('本地工作区目录', 'Local workspace folder')}</h3>
                <button type="button" className="ln-settings-button" disabled={!workspacePath || busy} onClick={() => void save(async () => {
                  if (!await window.topia.openLocalPath(workspacePath)) throw new Error(t('无法打开工作区目录。', 'Could not open the workspace folder.'))
                })}><FolderOpen size={14} aria-hidden />{t('打开目录', 'Open folder')}</button>
              </div>
              <p className="selectable-text ln-settings-path">{workspacePath}</p>
            </div>
            <WorkspaceCloudSyncCard busy={busy} onRun={save} />
          </div>}
          {section === 'sidebar' && <div className="ln-settings-list">
            {([['favorites', '收藏', 'Favorites'], ['pinned', '固定视图', 'Pinned views'], ['private', '私有页面', 'Private pages']] as const).map(([id, zh, en]) =>
              <SettingRow key={id} label={t(zh, en)}>
                <select value={sidebarSections.collapsed?.[id] ? 'closed' : 'open'} className={fieldClass}
                  onChange={event => {
                    const collapsed = event.target.value === 'closed'
                    setSidebarSections(current => ({ ...current, collapsed: { ...current.collapsed, [id]: collapsed } }))
                  }}>
                  <option value="open">{t('展开', 'Expanded')}</option><option value="closed">{t('折叠', 'Collapsed')}</option>
                </select>
              </SettingRow>
            )}
          </div>}
          {open && section === 'sharing' && <SettingsSharing key={workspacePath} />}
          {section === 'data' && <SettingsData />}
          {section === 'about' && <SettingsAbout version={version} />}
          {section === 'shortcuts' && <Shortcuts version={version} />}
          {status && <p role={status.error ? 'alert' : 'status'} className="ln-settings-feedback">
            {!status.error && <Check size={15} aria-hidden />}{status.text}
          </p>}
          </div>
        </div>
      </section>
    </div>}
  </dialog>
}
