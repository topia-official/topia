import { useEffect, useState } from 'react'
import { Check, Copy, Globe } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { PublishedShare, ShareServiceStatus } from '../../../shared/ipc'

export function SettingsSharing() {
  const t = useUiText()
  const [saved, setSaved] = useState<ShareServiceStatus>()
  const [origin, setOrigin] = useState('')
  const [key, setKey] = useState('')
  const [pages, setPages] = useState<PublishedShare[]>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([window.topia.getShareService(), window.topia.listPublishedShares()]).then(([config, list]) => {
      if (!active) return
      setSaved(config); setOrigin(config.origin); setPages(list)
    }).catch(e => { if (active) setError(String(e)) })
    return () => { active = false }
  }, [])
  async function run(task: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('')
    try { await task() }
    catch (e) { setError(String(e).replace(/^Error invoking remote method .*?Error: /,'')) }
    finally { setBusy(false) }
  }
  const reuse = Boolean(saved?.configuredKey && origin.trim().replace(/\/$/,'') === saved.origin)
  const ready = Boolean(origin.trim() && (key.trim() || reuse))
  return <div className="space-y-5" data-share-service-form="">
    <fieldset disabled={busy || !saved} className="space-y-3">
      <legend className="font-semibold">{t('分享服务','Publishing service')}</legend>
      <label className="block text-sm">{t('服务地址','Service URL')}
        <input className="ln-settings-field selectable-text mt-1 w-full" type="url" data-share-origin="" value={origin} placeholder="https://…" onChange={e=>{setOrigin(e.target.value);setMessage('')}}/>
      </label>
      <label className="block text-sm">{t('发布密钥','Publishing key')}
        <input className="ln-settings-field selectable-text mt-1 w-full placeholder:text-[var(--text-primary)] placeholder:opacity-100" type="password" autoComplete="new-password" value={key}
          placeholder={reuse ? '••••••••' : undefined}
          title={reuse ? t('已保存密钥，输入新密钥可替换','Key saved. Type a new key to replace it.') : undefined}
          onChange={e=>{setKey(e.target.value);setMessage('')}}/>
      </label>
      <div className="flex items-center gap-2">
        <button className="ln-settings-button" data-share-test="" disabled={!ready} onClick={()=>void run(async()=>{
          await window.topia.testShareService(origin,key);setMessage(t('连接成功','Connection successful'))
        })}>{t('测试连接','Test connection')}</button>
        <button className="ln-settings-button ln-settings-button-primary" data-share-save="" disabled={!!origin.trim() && !ready} onClick={()=>void run(async()=>{
          const next=await window.topia.saveShareService(origin,key);setSaved(next);setOrigin(next.origin);setKey('')
          setMessage(t('已保存，适用于此设备上的所有页面','Saved for all pages on this device'))
        })}>{t('保存','Save')}</button>
      </div>
    </fieldset>
    {message && <p role="status" className="text-sm text-[var(--text-secondary)]">{message}</p>}
    {error && <p role="alert" className="text-sm text-[var(--accent-red)]">{error}</p>}
    <section aria-label={t('已发布页面','Published pages')} className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
      <h3 className="font-semibold">{t('此工作区已发布的页面','Published pages in this workspace')}</h3>
      {pages?.length === 0 && <p className="text-sm text-[var(--text-secondary)]">{t('此工作区暂无分享记录','No published pages in this workspace')}</p>}
      {pages?.map(page=><div key={page.pageId} data-published-page={page.pageId} className="flex items-center gap-3 border-b border-[var(--border-subtle)] py-2">
        <Globe size={16} className="shrink-0 text-[var(--text-secondary)]"/>
        <div className="min-w-0 flex-1"><div className="truncate text-sm" title={page.title}>{page.title}</div>
          <div className="truncate text-xs text-[var(--text-secondary)]" title={page.url}>{page.expiresAt && page.expiresAt<=Date.now()?t('已过期 · ','Expired · '):''}{page.url}</div></div>
        <button type="button" className="ln-settings-icon-button" title={t('复制网页链接','Copy web link')} aria-label={t('复制网页链接','Copy web link')} disabled={busy}
          onClick={()=>void run(async()=>{await navigator.clipboard.writeText(page.url);setCopied(page.pageId)})}>
          {copied===page.pageId?<Check size={15}/>:<Copy size={15}/>}</button>
        <button className="ln-settings-button" disabled={busy} data-revoke-share="" onClick={()=>void run(async()=>{
          await window.topia.revokePageShare(page.pageId)
          setPages(previous=>previous?.filter(p=>p.pageId!==page.pageId));setMessage(t('已撤回分享','Share unpublished'))
        })}>{t('撤回','Unpublish')}</button>
      </div>)}
    </section>
  </div>
}
