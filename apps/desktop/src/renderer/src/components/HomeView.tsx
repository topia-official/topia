import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useState } from 'react'
import { Clock, FilePlus2, FileText, Table2 } from 'lucide-react'
import { requestsNewTab, type SearchHit } from '@topia/core/shared'
import { formatDate, type DatePreferences } from '@topia/database'

interface HomeViewProps {
  profileName: string
  dateFormat: DatePreferences['dateFormat']
  onSelectPage: (pageId: string, newTab?: boolean) => void
  onCreatePage: () => void
  onCreateDatabase: () => void
}

function getGreeting(t: ReturnType<typeof useUiText>): string {
  const hour = new Date().getHours()
  if (hour < 12) return t('早上好', 'Good morning', true)
  if (hour < 18) return t('下午好', 'Good afternoon', true)
  return t('晚上好', 'Good evening', true)
}

export function HomeView({ profileName, dateFormat, onSelectPage, onCreatePage, onCreateDatabase }: HomeViewProps) {
  const t = useUiText()
  const [recentPages, setRecentPages] = useState<SearchHit[]>([])

  useEffect(() => {
    void window.topia.search('', 12, { recentOnly: true }).then(setRecentPages)
  }, [])

  return (
    <main className="topia-scroller flex-1 overflow-y-auto bg-[var(--bg-canvas)] px-12 py-14">
      <div className="mx-auto max-w-[860px]">
        <h1 className="mb-10 text-center text-[30px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
          {profileName ? `${getGreeting(t)}, ${profileName}` : getGreeting(t)}
        </h1>

        <section className="mb-10">
          <div className="mb-3 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-muted)]">
            <Clock size={14} />
            <span>{t('最近访问', 'Recently visited', true)}</span>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
            {recentPages.map((p) => (
              <button
                key={p.pageId}
                type="button"
                onClick={event => onSelectPage(p.pageId, requestsNewTab(event))}
                onAuxClick={event => { if (event.button === 1) onSelectPage(p.pageId, true) }}
                className="flex h-[132px] flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-left shadow-2xs transition-all hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-md"
              >
                <div className="h-[44px] w-full bg-[var(--bg-sidebar)]" />
                <div className="-mt-4 flex flex-1 flex-col justify-between px-3 pb-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-[20px] shadow-2xs">
                    {<PageIcon value={p.pageIcon} fallback={<FileText size={16} className="text-[var(--text-muted)]" />} />}
                  </div>
                  <div>
                    <div className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {p.pageTitle}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {p.lastVisitedTime != null && formatDate(new Date(p.lastVisitedTime), dateFormat)}
                    </div>
                  </div>
                </div>
              </button>
            ))}

            <button
              type="button"
              onClick={onCreatePage}
              className="flex h-[132px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-strong)] text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <FilePlus2 size={18} />
              <span>{t('新建页面', 'New page', true)}</span>
            </button>

            <button
              type="button"
              onClick={onCreateDatabase}
              className="flex h-[132px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-strong)] text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Table2 size={18} />
              <span>{t('新建数据库', 'New database', true)}</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}
