import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, Copy, Globe, Link2 } from 'lucide-react'
import { workspaceLink } from '@topia/core/shared'
import { useUiText } from '@topia/core/ui-language'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { useMenuPosition } from '@topia/editor'
import type { PageShareStatus } from '../../../shared/ipc'
import './web-share.css'

interface Props { pageId: string; views: Record<string,string>; onSettings: () => void }
export function WebShare({pageId, views, onSettings}: Props) {
  const t = useUiText()
  const [open,setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return <><button ref={trigger} type="button" data-web-share="" aria-haspopup="dialog" aria-expanded={open}
    onClick={()=>setOpen(v=>!v)} className="flex h-7 items-center gap-1 rounded px-2 text-[12px] hover:bg-[var(--bg-hover)]">
    <Globe size={14}/>{t('分享','Share')}</button>
    {open && trigger.current && createPortal(<SharePanel pageId={pageId} views={views} onSettings={onSettings}
      opener={trigger.current} close={()=>setOpen(false)}/>,document.body)}</>
}

function SharePanel({pageId,views,opener,close,onSettings}: Props & {opener:HTMLElement;close:()=>void}) {
  const t = useUiText()
  const panel = useMenuPosition<HTMLDivElement>(()=>opener.getBoundingClientRect(),'below')
  const [status,setStatus] = useState<PageShareStatus>()
  const [password,setPassword] = useState('')
  const [omitAttachments,setOmitAttachments] = useState(false)
  const [mode,setMode] = useState('keep')
  const [days,setDays] = useState(-1)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [copied,setCopied] = useState<'local'|'web'>()
  const [confirm,setConfirm] = useState(false)
  useLayoutEffect(()=>{
    let active = true
    void window.topia.getPageShareStatus(pageId).then(s=>{if(active){setStatus(s);setOmitAttachments(!!s.omitAttachments)}})
      .catch(e=>{if(active)setError(String(e))})
    return ()=>{active=false}
  },[pageId])
  useLayoutEffect(()=>{
    panel.current?.focus({preventScroll:true})
    return registerDismissibleLayer(panel.current!,{contains:node=>opener.contains(node),onDismiss:reason=>{
      close(); if(reason==='escape')opener.focus()
    }})
  },[opener,panel])
  async function copy(kind: 'local'|'web') {
    try {
      await navigator.clipboard.writeText(kind === 'local' ? workspaceLink({pageId}) : status!.url!)
      setCopied(kind);setError('')
    } catch(e) {setError(String(e))}
  }
  const configured = Boolean(status?.origin && status.configuredKey)
  const oldService = Boolean(status?.url && new URL(status.url).origin !== status.origin)
  function configure() { close(); onSettings() }
  async function publish() {
    setBusy(true);setError('')
    try {
      const next = await window.topia.publishPageShare(pageId,views,{password:mode==='set'?password:'',keepPassword:mode==='keep',days,omitAttachments})
      setStatus(next);setMode('keep');setDays(-1);setPassword('')
      setConfirm(false);setCopied(undefined)
    } catch(e) {setError(String(e).replace(/^Error invoking remote method .*?Error: /,''))}
    finally {setBusy(false)}
  }
  async function revoke() {
    if(!confirm){setConfirm(true);return}
    setBusy(true);setError('')
    try {setStatus(await window.topia.revokePageShare(pageId));setOmitAttachments(false);setConfirm(false);setCopied(undefined)}
    catch(e){setError(String(e))} finally {setBusy(false)}
  }
  return <div ref={panel} role="dialog" tabIndex={-1} aria-label={t('分享','Share')} className="topia-share-panel">
    <button className="share-local" onClick={()=>void copy('local')}><Link2 size={16}/><span>{t('复制 Topia 内部链接','Copy Topia link')}</span>
      {copied==='local'?<Check size={14} aria-label={t('已复制','Copied')}/>:<Copy size={14}/>}</button>
    <div className="share-body">
      <div className="share-row"><strong><Globe size={15}/>{t('网页分享','Share to web')}</strong>
        <span className="share-status">{status && (status.url?t('已发布','Published'):t('未发布','Unpublished'))}</span></div>
      {status?.url && <button className="share-url" onClick={()=>void copy('web')} title={status.url}><span>{status.url}</span>
        {copied==='web'?<Check size={14}/>:<Copy size={14} aria-label={t('复制网页链接','Copy web link')}/>}</button>}
      {configured && !oldService && <fieldset disabled={busy}>
        <label className="share-row">{t('谁可以查看','Who can read')}<select value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="keep">{status?.url?t('保持当前设置','Keep current'):t('持链接可读','Anyone with link')}</option><option value="set">{t('设置密码','Set password')}</option>
          {status?.url&&<option value="clear">{t('移除密码','Remove password')}</option>}</select></label>
        {mode==='set'&&<label>{t('访问密码','Access password')}<input type="password" autoComplete="new-password" value={password} maxLength={256} onChange={e=>setPassword(e.target.value)}/></label>}
        <label className="share-row">{t('有效期','Expires')}<select value={days} onChange={e=>setDays(Number(e.target.value))}>
          <option value={-1}>{status?.url?t('保持当前设置','Keep current'):t('长期有效','Never')}</option>{status?.url&&<option value={0}>{t('长期有效','Never')}</option>}
          {[7,30,90].map(n=><option key={n} value={n}>{n} {t('天','days')}</option>)}</select></label>
        <label className="share-row">{t('跳过本地图片和附件','Skip local images and files')}
          <input type="checkbox" checked={omitAttachments} onChange={e=>setOmitAttachments(e.target.checked)}/></label>
      </fieldset>}
      {error&&<p role="alert">{error}</p>}
      <div className="share-row share-footer">{status?.url&&<button className="share-revoke" disabled={busy} onClick={()=>void revoke()}>{confirm?t('确认撤回','Confirm unpublish'):t('撤回分享','Unpublish')}</button>}
        {configured && !oldService && <button data-publish-page="" className="share-publish" disabled={busy || (mode==='set' && !password)} onClick={()=>void publish()}>
          {busy?t('处理中…','Working…'):status?.url?t('更新分享','Update share'):t('发布此页','Publish page')}</button>}</div>
      {oldService && <small>{t('此链接使用原服务，撤回后可重新发布。','This link uses the previous service. Unpublish it before publishing again.')}</small>}
      {status && <div className="share-service"><span>{configured ? new URL(status.origin).host : t('尚未配置分享服务','Publishing service not configured')}</span>
        <button data-share-settings="" disabled={busy} onClick={configure}>
          {configured?t('配置服务','Configure service'):t('前往配置','Set up service')}<ArrowUpRight size={12}/>
        </button></div>}
    </div>
  </div>
}
