import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { PublishedPage } from '@topia/core'
import { PublishedPageView } from './PublishedPageView'
import './published-page.css'
import 'katex/dist/katex.min.css'
import './viewer.css'

type ThemeMode = 'light' | 'dark'

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('topia_share_theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* ignore */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function TopiaMark() {
  return (
    <svg viewBox="0 0 1024 1024" width="22" height="22" aria-hidden="true" className="viewer-brand-icon">
      <rect width="1024" height="1024" rx="224" fill="#17241E" />
      <path d="M496 260C492 180 556 132 660 136C648 212 584 268 496 260Z" fill="#B6DB98" />
      <path d="M512 332C448 260 316 256 244 340C168 428 180 580 252 684C324 788 448 844 512 868L772 652C832 572 844 428 772 340C700 252 576 260 512 332Z" fill="#F48469" />
      <path d="M512 868C534.4 748 568 681.6 638.4 664C684 652.8 734.4 656.8 772 652L512 868Z" fill="#FCE0C4" />
    </svg>
  )
}

function Viewer() {
  const id = /^\/s\/([a-f0-9-]{36})\/?$/.exec(location.pathname)?.[1]
  const [page, setPage] = useState<PublishedPage>()
  const [loading, setLoading] = useState(true)
  const [locked, setLocked] = useState(false)
  const [message, setMessage] = useState('')
  const [password, setPassword] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('topia_share_theme', theme) } catch { /* ignore */ }
  }, [theme])

  async function load() {
    if (!id) {
      setLoading(false)
      setMessage('请使用完整的 Topia 分享链接（格式：/s/<id>）。')
      return
    }
    setLoading(true)
    try {
      const response = await fetch('/api/' + id)
      if (response.status === 401) {
        setLocked(true)
        setMessage('')
        return
      }
      if (!response.ok) {
        throw new Error(response.status === 404 ? '此分享已撤回、已过期，或链接有误。' : '暂时无法读取分享内容。')
      }
      const data = await response.json()
      setPage(data)
      setLocked(false)
      setMessage('')
      document.title = data.title + ' · Topia'
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '网络连接失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 1800)
    } catch { /* ignore */ }
  }

  return (
    <div className="viewer-shell">
      <header className="viewer-header">
        <div className="viewer-header-inner">
          <a className="viewer-brand" href="https://topia-official.github.io/topia/" target="_blank" rel="noopener noreferrer">
            <TopiaMark />
            <span className="viewer-brand-name">Topia</span>
            <span className="viewer-brand-tag">网页分享</span>
          </a>
          <div className="viewer-actions">
            {page && (
              <button type="button" className="viewer-btn" onClick={() => void copyLink()}>
                {copiedLink ? '已复制链接' : '复制链接'}
              </button>
            )}
            <button
              type="button"
              className="viewer-btn"
              aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? '☀ 浅色' : '☾ 深色'}
            </button>
          </div>
        </div>
      </header>

      <main className="viewer-main">
        {page ? (
          <PublishedPageView page={page} assetUrl={(hash) => '/api/' + id + '/files/' + hash} />
        ) : loading ? (
          <div className="viewer-skeleton" aria-busy="true" aria-label="正在加载分享内容">
            <div className="skel-line skel-title" />
            <div className="skel-line" />
            <div className="skel-line skel-short" />
            <div className="skel-block" />
          </div>
        ) : locked ? (
          <section className="viewer-state-card" aria-live="polite">
            <div className="viewer-state-icon" aria-hidden="true">🔒</div>
            <h2>此页面受密码保护</h2>
            <p>输入分享者提供的访问密码即可阅读内容。</p>
            <form
              className="viewer-unlock-form"
              onSubmit={async (event) => {
                event.preventDefault()
                setUnlocking(true)
                setMessage('')
                try {
                  const res = await fetch('/api/' + id + '/unlock', { method: 'POST', body: password })
                  if (res.ok) {
                    setPassword('')
                    await load()
                  } else {
                    setMessage(res.status === 429 ? '尝试次数过多，请稍后再试。' : '访问密码有误，请重新输入。')
                  }
                } catch {
                  setMessage('网络连接失败，请稍后重试。')
                } finally {
                  setUnlocking(false)
                }
              }}
            >
              <input
                autoFocus
                required
                type="password"
                placeholder="输入访问密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="submit" className="viewer-btn-primary" disabled={unlocking || !password}>
                {unlocking ? '验证中…' : '解锁查看'}
              </button>
            </form>
            {message && <p className="viewer-error" role="alert">{message}</p>}
          </section>
        ) : (
          <section className="viewer-state-card" aria-live="polite">
            <div className="viewer-state-icon" aria-hidden="true">🌿</div>
            <h2>无法打开此分享</h2>
            <p>{message || '链接可能已撤回、已过期或格式有误。'}</p>
          </section>
        )}
      </main>

      <footer className="viewer-footer">
        <a href="https://topia-official.github.io/topia/" target="_blank" rel="noopener noreferrer">
          Powered by <strong>Topia（桃源）</strong> · 100% 本地优先的开源知识库
        </a>
      </footer>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Viewer />)
