import { PageIcon } from '@topia/core/page-icon'
import { useUiText } from '@topia/core/ui-language'
import { requestsNewTab, type PageTreeNode } from '@topia/core/shared'
import { ChevronDown, ChevronRight, FileText, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'

interface SidebarGroup {
  id: string
  name: string
  pageIds: string[]
}

export interface SidebarSectionState {
  collapsed?: Record<string, boolean>
  groups?: SidebarGroup[]
}

export type SetSidebarSections = Dispatch<SetStateAction<SidebarSectionState>>

export const PAGE_DRAG_TYPE = 'application/x-topia-page'
const sectionAction = 'flex size-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
const fieldClass = 'selectable-text w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[13px] outline-none focus:border-[var(--accent-blue)]'

export function SidebarSectionToggle({ id, name, sections, setSections }: {
  id: string
  name: string
  sections: SidebarSectionState
  setSections: SetSidebarSections
}) {
  const isCollapsed = Boolean(sections.collapsed?.[id])
  const Chevron = isCollapsed ? ChevronRight : ChevronDown
  return <button type="button" data-sidebar-section-toggle={id} aria-expanded={!isCollapsed}
    onClick={() => setSections(current => ({
      ...current,
      collapsed: { ...current.collapsed, [id]: !current.collapsed?.[id] }
    }))}
    className="flex w-full min-w-0 flex-1 items-center gap-1 rounded px-1 py-1 text-left text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
    <Chevron size={13} className="shrink-0" aria-hidden />
    <span className="truncate" title={name}>{name}</span>
  </button>
}

export function SidebarGroups({ sections, setSections, pageTree, favorites, draggingPageId, activePageId, onSelectPage }: {
  sections: SidebarSectionState
  setSections: SetSidebarSections
  pageTree: PageTreeNode[]
  favorites: PageTreeNode[]
  draggingPageId: string | null
  activePageId: string | null
  onSelectPage: (pageId: string, newTab?: boolean) => void
}) {
  const t = useUiText()
  const [nameEditor, setNameEditor] = useState<{ id?: string; name: string } | null>(null)
  const [picker, setPicker] = useState<{ id: string; query: string } | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const groups = sections.groups ?? []
  const pages = useMemo(() => {
    const byId = new Map<string, { page: PageTreeNode; path: string }>()
    const visit = (nodes: PageTreeNode[], path = '') => {
      for (const page of nodes) {
        byId.set(page.id, { page, path })
        visit(page.children, path ? `${path} / ${page.title}` : page.title)
      }
    }
    visit(pageTree)
    for (const page of favorites) if (!byId.has(page.id)) byId.set(page.id, { page, path: '' })
    return byId
  }, [pageTree, favorites])

  function updateGroup(id: string, update: (group: SidebarGroup) => SidebarGroup) {
    setSections(current => ({ ...current, groups: current.groups?.map(group => group.id === id ? update(group) : group) }))
  }

  function addPage(id: string, pageId: string) {
    setSections(current => ({
      ...current,
      collapsed: { ...current.collapsed, [id]: false },
      groups: current.groups?.map(group => group.id === id && !group.pageIds.includes(pageId)
        ? { ...group, pageIds: [...group.pageIds, pageId] } : group)
    }))
    setPicker(null)
  }

  const nameForm = <form className="flex items-center gap-1 px-1 py-1"
    onSubmit={event => {
      event.preventDefault()
      const name = nameEditor?.name.trim()
      if (!name) return
      if (nameEditor?.id) updateGroup(nameEditor.id, group => ({ ...group, name }))
      else {
        const group = { id: crypto.randomUUID(), name, pageIds: [] }
        setSections(current => ({ ...current, groups: [...(current.groups ?? []), group] }))
      }
      setNameEditor(null)
    }}>
    <input autoFocus aria-label={t('分组名称', 'Group name')} placeholder={t('分组名称', 'Group name')} maxLength={80} value={nameEditor?.name ?? ''}
      onFocus={event => event.currentTarget.select()}
      onChange={event => setNameEditor(editor => editor && { ...editor, name: event.target.value })}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
          event.stopPropagation()
          setNameEditor(null)
        }
      }}
      className={fieldClass} />
    <button type="submit" disabled={!nameEditor?.name.trim()}
      className="rounded px-2 py-1 text-xs text-[var(--accent-blue)] hover:bg-[var(--bg-hover)] disabled:opacity-50">{t('保存', 'Save')}</button>
  </form>

  return <div className="mb-2">
    {groups.map(group => {
      const currentPicker = picker?.id === group.id ? picker : null
      const candidates = currentPicker ? Array.from(pages.values()).filter(({ page, path }) =>
        !group.pageIds.includes(page.id) && `${path}/${page.title}`.toLocaleLowerCase()
          .includes(currentPicker.query.trim().toLocaleLowerCase())) : []
      const canDrop = Boolean(draggingPageId && !group.pageIds.includes(draggingPageId))
      return <section key={group.id} data-sidebar-custom-section={group.id} className="mb-2">
        {nameEditor?.id === group.id ? nameForm : <div
          onDragOver={event => {
            if (!canDrop || !event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'link'
            setDropId(group.id)
          }}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropId(null)
          }}
          onDrop={event => {
            setDropId(null)
            if (!canDrop || !draggingPageId || event.dataTransfer.getData(PAGE_DRAG_TYPE) !== draggingPageId) return
            event.preventDefault()
            addPage(group.id, draggingPageId)
          }}
          className={`group flex items-center gap-0.5 rounded ${dropId === group.id && canDrop ? 'bg-[var(--accent-blue)]/15' : ''}`}>
          <SidebarSectionToggle id={group.id} name={group.name} sections={sections} setSections={setSections} />
          <div className="flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
            <button type="button" data-sidebar-group-add="" title={t('添加页面', 'Add page')}
              aria-label={t(`添加页面到 ${group.name}`, `Add page to ${group.name}`)} aria-expanded={Boolean(currentPicker)}
              onClick={() => setPicker(currentPicker ? null : { id: group.id, query: '' })} className={sectionAction}>
              <Plus size={13} aria-hidden />
            </button>
            <button type="button" title={t('重命名分组', 'Rename group')} aria-label={t(`重命名分组 ${group.name}`, `Rename group ${group.name}`)}
              onClick={() => { setPicker(null); setNameEditor({ id: group.id, name: group.name }) }} className={sectionAction}>
              <Pencil size={12} aria-hidden />
            </button>
            <button type="button" title={t('删除分组（保留页面）', 'Delete group (keep pages)')} aria-label={t(`删除分组 ${group.name}`, `Delete group ${group.name}`)}
              onClick={() => {
                setSections(current => {
                  const collapsed = { ...current.collapsed }
                  delete collapsed[group.id]
                  return { collapsed, groups: current.groups?.filter(item => item.id !== group.id) }
                })
                if (currentPicker) setPicker(null)
              }} className={sectionAction}><Trash2 size={13} aria-hidden /></button>
          </div>
        </div>}
        {currentPicker && <div className="mt-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
          onKeyDown={event => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.stopPropagation()
            const section = event.currentTarget.parentElement
            section?.querySelector<HTMLButtonElement>('[data-sidebar-group-add]')?.focus()
            setPicker(null)
          }}>
          <input autoFocus type="search" aria-label={t('搜索要添加的页面', 'Find a page to add')} placeholder={t('搜索页面…', 'Search pages…')} value={currentPicker.query}
            onChange={event => setPicker({ id: group.id, query: event.target.value })} className={fieldClass} />
          <div className="topia-scroller mt-1 max-h-44 overflow-y-auto">
            {candidates.map(({ page, path }) => <button key={page.id} type="button" data-sidebar-add-page={page.id}
              onClick={() => addPage(group.id, page.id)}
              className="block w-full rounded px-2 py-1 text-left text-[13px] hover:bg-[var(--bg-hover)]">
              <span className="block truncate">{page.title}</span>
              {path && <span className="block truncate text-[11px] text-[var(--text-secondary)]">{path}</span>}
            </button>)}
            {!candidates.length && <p className="px-2 py-1 text-xs text-[var(--text-secondary)]">{t('没有可添加的页面', 'No pages to add')}</p>}
          </div>
        </div>}
        {!sections.collapsed?.[group.id] && group.pageIds.map(pageId => {
          const entry = pages.get(pageId)
          if (!entry) return null
          const { page } = entry
          return <div key={page.id} data-sidebar-group-page={page.id}
            className={`group flex items-center rounded-[6px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] ${activePageId === page.id ? 'bg-[var(--bg-active)] font-medium' : ''}`}>
            <button type="button" title={page.title} aria-current={activePageId === page.id ? 'page' : undefined}
              onClick={event => onSelectPage(page.id, requestsNewTab(event))}
              className="flex h-[30px] min-w-0 flex-1 items-center gap-2 px-2 text-left text-[13.5px]">
              <span className="shrink-0"><PageIcon value={page.icon} fallback={<FileText size={14} />} /></span>
              <span className="truncate">{page.title}</span>
            </button>
            <button type="button" title={t('从分组移除', 'Remove from group')} aria-label={t(`从分组移除 ${page.title}`, `Remove ${page.title} from group`)}
              onClick={() => updateGroup(group.id, item => ({ ...item, pageIds: item.pageIds.filter(id => id !== page.id) }))}
              className={`${sectionAction} mr-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`}>
              <X size={13} aria-hidden />
            </button>
          </div>
        })}
      </section>
    })}
    {nameEditor && !nameEditor.id ? nameForm : <button type="button"
      onClick={() => { setPicker(null); setNameEditor({ name: '' }) }}
      className="flex items-center gap-1 rounded px-1 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
      <Plus size={13} aria-hidden />{t('新建分组', 'New group')}
    </button>}
  </div>
}
