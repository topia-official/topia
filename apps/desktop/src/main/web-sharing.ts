import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { getOrCreateDeviceId } from './cloud-sync'
import { buildPublishedPage, richTextToPlainText, type TopiaEngine } from '@topia/core'
import type { PageShareStatus, PublishedShare, PublishSettings } from '../shared/ipc'

const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
interface ShareRecord {
  origin: string
  id: string
  owner: string
  omitAttachments?: boolean
  published: boolean
  pageId?: string
  workspace?: string
  title?: string
  expiresAt?: number
}
interface ServiceConfig { origin: string; encryptedToken?: string }

function serverOrigin(raw: string) {
  const url = new URL(raw)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))))
    throw new Error('请输入 HTTPS 服务地址，本机调试可使用 http://localhost:端口')
  return url.origin
}
export function registerWebSharing(engine: () => TopiaEngine) {
  const directory = join(app.getPath('userData'),'web-shares')
  const pending = new Set<string>()
  const filename = (core: TopiaEngine,id: string) => join(directory,hash(core.workspaceDir+'\0'+id)+'.json')
  function load(file: string): ShareRecord | undefined {
    return existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : undefined
  }
  function save(file: string, record: ShareRecord) {
    mkdirSync(directory,{recursive:true,mode:0o700})
    writeFileSync(file+'.tmp',JSON.stringify(record),{mode:0o600})
    renameSync(file+'.tmp',file)
  }
  const configFile = join(app.getPath('userData'),'web-share-service.json')
  function config(): ServiceConfig {
    if (existsSync(configFile)) return JSON.parse(readFileSync(configFile,'utf8'))
    const raw = process.env.TOPIA_SHARE_URL
    return {origin: raw ? serverOrigin(raw) : ''}
  }
  function envToken(origin: string) {
    return origin && process.env.TOPIA_SHARE_URL && origin === serverOrigin(process.env.TOPIA_SHARE_URL)
      ? process.env.TOPIA_SHARE_TOKEN ?? '' : ''
  }
  function status(record?: ShareRecord): PageShareStatus {
    const saved = config()
    return {origin:saved.origin, configuredKey:Boolean(saved.encryptedToken || envToken(saved.origin)),
      expiresAt:record?.expiresAt,
      omitAttachments:record?.omitAttachments ?? false,
      url:record?.published ? record.origin+'/s/'+record.id : undefined}
  }
  function notifyShareChanged(pageId: string) {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send('share:changed', pageId)
    }
  }
  async function credential(origin: string, supplied: string) {
    if (supplied.trim()) return supplied.trim()
    const saved = config()
    if (origin === saved.origin && saved.encryptedToken) {
      return (await safeStorage.decryptStringAsync(Buffer.from(saved.encryptedToken,'base64'))).result
    }
    const token = envToken(origin)
    if (!token) throw new Error('请输入此服务的发布密钥')
    return token
  }

  function listShares(core: TopiaEngine) {
    if (!existsSync(directory)) return []
    const scope = hash(core.workspaceDir)
    const list: PublishedShare[] = []
    let legacyIds: Map<string,string> | undefined
    for (const name of readdirSync(directory)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
      const file = join(directory,name)
      const record = load(file)
      if (!record?.published || (record.workspace && record.workspace !== scope)) continue
      let pageId = record.pageId
      if (!pageId) {
        // Earlier versions keyed receipts by workspace path + page ID, without storing either.
        legacyIds ??= new Map(core.db.all<{id:string}>("SELECT id FROM blocks WHERE type IN ('page','collection_view_page')")
          .map(({id}) => [filename(core,id),id]))
        pageId = legacyIds.get(file)
      }
      if (!pageId || filename(core,pageId) !== file) continue
      const page = core.getBlock(pageId)
      const title = (page && richTextToPlainText(page.properties.title)) || record.title || 'Untitled'
      if (!record.pageId) save(file,{...record,pageId,workspace:scope,title})
      list.push({pageId,title,url:record.origin+'/s/'+record.id,expiresAt:record.expiresAt})
    }
    return list.sort((a,b)=>a.title.localeCompare(b.title))
  }
  async function run<T>(file: string, task: () => Promise<T>) {
    if (pending.has(file)) throw new Error('发布操作进行中')
    pending.add(file)
    try { return await task() } finally { pending.delete(file) }
  }
  async function send(record: ShareRecord, method: string, token?: string, body?: FormData) {
    const res = await fetch(record.origin+'/api/'+record.id,{method,body,redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{'X-Share-Owner':record.owner, 'X-Share-Device':hash(record.origin+'|'+getOrCreateDeviceId(app.getPath('userData'))),...(token ? {Authorization:'Bearer '+token} : {})}})
    const reply = await res.json().catch(() => null) as {error?: string,published?:boolean,revoked?:boolean} | null
    if (!res.ok || !(method === 'PUT' ? reply?.published : reply?.revoked)) throw new Error(reply?.error || '分享服务响应异常 (HTTP '+res.status+')')
  }
  ipcMain.handle('share:service',() => status())
  ipcMain.handle('share:list',() => listShares(engine()))
  ipcMain.handle('share:save-service',(_,rawOrigin: string, token: string) => run(configFile, async () => {
    const origin = rawOrigin.trim() ? serverOrigin(rawOrigin.trim()) : ''
    const saved = config()
    let encryptedToken = saved.origin === origin ? saved.encryptedToken : undefined
    if (origin && token.trim()) {
      encryptedToken = (await safeStorage.encryptStringAsync(token.trim())).toString('base64')
    } else if (origin && !encryptedToken && !envToken(origin)) throw new Error('请输入此服务的发布密钥')
    writeFileSync(configFile+'.tmp',JSON.stringify({origin,encryptedToken}),{mode:0o600})
    renameSync(configFile+'.tmp',configFile)
    return status()
  }))
  ipcMain.handle('share:test-service',async (_,rawOrigin: string, token: string) => {
    const origin = serverOrigin(rawOrigin.trim())
    const res = await fetch(origin+'/api/connection',{headers:{Authorization:'Bearer '+await credential(origin,token)},
      redirect:'error',signal:AbortSignal.timeout(10000)})
    if (res.status === 403) throw new Error('发布密钥无效')
    const result = await res.json().catch(()=>null) as {service?:string} | null
    if (!res.ok || result?.service !== 'topia-share') throw new Error('分享服务未就绪，请检查地址、服务版本和存储绑定')
  })
  ipcMain.handle('share:status',(_,id: string) => status(load(filename(engine(),id))))
  ipcMain.handle('share:publish',(_,id: string,views: Record<string,string>,options: PublishSettings) => {
    const core = engine(), file = filename(core,id)
    return run(file,async () => {
      const {origin} = config()
      if (!origin) throw new Error('请在设置中配置分享服务')
      let record = load(file)
      if (record && record.origin !== origin && record.published) throw new Error('请先撤回原服务上的分享')
      const token = await credential(origin,'')
      const { document, assets } = buildPublishedPage(core,id,views,true, options.omitAttachments === true)
      const raw = JSON.stringify(document)
      const body = new FormData()
      body.set('snapshot',raw); body.set('days',String(options.days))
      body.set('password',options.password); body.set('keepPassword',String(options.keepPassword))
      for (const [key, asset] of Object.entries(assets)) {
        const local = core.assets.resolveAssetFilePath(asset.id)
        if (!local) throw new Error('找不到附件')
        const bytes = readFileSync(local.filePath)
        if (hash(bytes) !== key) throw new Error('附件校验失败')
        body.set(key,new Blob([new Uint8Array(bytes)],{type:asset.mime}),key)
      }
      if (!record || record.origin !== origin) {
        record = { origin, id:randomUUID(), owner:randomBytes(32).toString('hex'), published:false }
        save(file,record)
      }
      await send(record,'PUT',token,body)
      record.omitAttachments = options.omitAttachments === true
      record.pageId = id
      record.workspace = hash(core.workspaceDir)
      record.title = document.title
      if (options.days >= 0) record.expiresAt = options.days ? Date.now()+options.days*86400000 : undefined
      record.published = true
      save(file,record)
      notifyShareChanged(id)
      return status(record)
    })
  })
  ipcMain.handle('share:revoke',(_,id: string) => {
    const file = filename(engine(),id)
    return run(file,async () => {
      const record = load(file)
      if (record) {
        await send(record,'DELETE')
        unlinkSync(file)
        notifyShareChanged(id)
      }
      return status()
    })
  })
}
