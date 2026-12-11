// Pages Functions run on Workers. The bucket is private; every read passes through D1.
const MB = 1024 * 1024
const encoder = new TextEncoder()
const hashPattern = /^[a-f0-9]{64}$/
const allowedMime = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/(mpeg|wav|ogg|mp4)|video\/(mp4|webm|quicktime))$/
const headers = {'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'}
const json = (data, status = 200) => Response.json(data, {status, headers})
const hex = buffer => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2,'0')).join('')
async function digest(value) { return hex(await crypto.subtle.digest('SHA-256', typeof value === 'string' ? encoder.encode(value) : value)) }
async function canPublish(request, env) {
  return !!env.PUBLISH_TOKEN && await digest(request.headers.get('Authorization') ?? '') === await digest('Bearer '+env.PUBLISH_TOKEN)
}
async function passwordKey(id, password) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2', salt:encoder.encode(id), iterations:100000, hash:'SHA-256'}, key, 256))
}
async function withinQuota(db, subject, limit) {
  const day = new Date().toISOString().slice(0,10)
  const result = await db.prepare('INSERT INTO quota VALUES(?,?,1) ON CONFLICT(day,subject) DO UPDATE SET used=used+1 WHERE used < ?')
    .bind(day, subject, limit).run()
  return !!result.meta.changes
}
async function removeObjects(bucket, prefix) {
  let cursor
  do {
    const list = await bucket.list({prefix, cursor})
    if (list.objects.length) await bucket.delete(list.objects.map(object => object.key))
    cursor = list.truncated ? list.cursor : undefined
  } while (cursor)
}
function fail(message) { throw new Error(message) }
function matchesMediaHeader(buffer, mime) {
  const bytes = new Uint8Array(buffer)
  const ascii = (start, size) => String.fromCharCode(...bytes.subarray(start,start+size))
  switch (mime) {
    case 'image/png': return hex(bytes.slice(0,8)) === '89504e470d0a1a0a'
    case 'image/jpeg': return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    case 'image/gif': return ['GIF87a','GIF89a'].includes(ascii(0,6))
    case 'image/webp': return ascii(0,4) === 'RIFF' && ascii(8,4) === 'WEBP'
    case 'application/pdf': return ascii(0,5) === '%PDF-'
    case 'audio/wav': return ascii(0,4) === 'RIFF' && ascii(8,4) === 'WAVE'
    case 'audio/mpeg': return ascii(0,3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 224) === 224)
    case 'audio/ogg': return ascii(0,4) === 'OggS'
    case 'video/webm': return hex(bytes.slice(0,4)) === '1a45dfa3'
    case 'audio/mp4': case 'video/mp4': case 'video/quicktime': return ascii(4,4) === 'ftyp'
    default: return false
  }
}
async function receive(request) {
  const length = Number(request.headers.get('content-length'))
  if (!length || length > 21 * MB) fail('Upload too large or missing length')
  const form = await request.formData()
  const raw = form.get('snapshot')
  if (typeof raw !== 'string' || encoder.encode(raw).length > MB) fail('Invalid snapshot size')
  const doc = JSON.parse(raw)
  if (doc?.version !== 1 || typeof doc.title !== 'string' || !Array.isArray(doc.body)) fail('Invalid snapshot')
  const hashes = new Set()
  let nodes = 0
  function check(list, depth) {
    if (!Array.isArray(list) || depth > 100) fail('Invalid nesting')
    for (const node of list) {
      if (!node || typeof node.kind !== 'string' || ++nodes > 50000) fail('Invalid content')
      if ((node.text !== undefined && typeof node.text !== 'string') || (node.href !== undefined && typeof node.href !== 'string')) fail('Invalid text')
      if (node.asset) {
        if (!hashPattern.test(node.asset)) fail('Invalid asset')
        hashes.add(node.asset)
      }
      if (node.children) check(node.children, depth+1)
    }
  }
  check(doc.body,0)
  const assets = {}
  const files = []
  let bytes = encoder.encode(raw).length
  if (hashes.size > 100) fail('Maximum 100 attachments per page')
  for (const hash of hashes) {
    const file = form.get(hash)
    if (!file || !allowedMime.test(file.type) || file.size > 5 * MB) fail('Unsupported attachment or file exceeds 5 MB')
    bytes += file.size
    if (bytes > 20 * MB) fail('Page exceeds 20 MB')
    const buffer = await file.arrayBuffer()
    if (!matchesMediaHeader(buffer,file.type)) fail('Attachment contents do not match the media type')
    if (await digest(buffer) !== hash) fail('Attachment checksum mismatch')
    assets[hash] = file.type
    files.push({hash, buffer})
  }
  const days = Number(form.get('days') ?? 0)
  if (![-1,0,7,30,90].includes(days)) fail('Invalid expiry')
  const password = form.get('password')
  if (typeof password !== 'string' || password.length > 256) fail('Invalid password')
  return {raw, files, assets, days, password, keepPassword: form.get('keepPassword') === 'true'}
}

export async function onRequest({request, env, params, waitUntil}) {
  const [id, route, hash, extra] = params.path ?? []
  if (id === 'connection' && !route && request.method === 'GET') {
    if (!await canPublish(request,env)) return json({error:'Invalid publishing key'},403)
    await Promise.all([env.DB.prepare('SELECT id FROM shares LIMIT 0').all(), env.FILES?.head('connection-check')])
    return json({service:'topia-share', attachments:Boolean(env.FILES)})
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) || extra) return json({error:'Unavailable'},404)
  const db = env.DB
  const get = () => db.prepare('SELECT * FROM shares WHERE id=?').bind(id).first()
  const unavailable = () => json({error:'This share is unavailable.'},404)
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  if (!route && ['PUT','DELETE'].includes(request.method)) {
    const key = request.headers.get('X-Share-Owner') ?? ''
    if (!hashPattern.test(key)) return unavailable()
    if (request.method === 'PUT' && !await canPublish(request,env))
      return json({error:'发布密钥无效，请检查分享服务配置。'},403)
    const owner = await digest(key)
    const old = await get()
    if (old && old.owner !== owner) return unavailable()
    if (request.method === 'DELETE') {
      if (old) {
        await db.prepare('UPDATE shares SET revoked=1, snapshot=\'\', assets=\'{}\' WHERE id=? AND owner=?').bind(id,owner).run()
        if (env.FILES) await removeObjects(env.FILES, id+'/')
      }
      return json({revoked:true})
    }
    if (old?.revoked) return json({error:'Share revoked'},410)
    const device = request.headers.get('X-Share-Device') ?? ''
    if (!hashPattern.test(device)) return json({error:'Invalid publishing device'},400)
    if (!await withinQuota(db,'publish-ip:'+await digest(ip),30) || !await withinQuota(db,'publish-device:'+device,30))
      return json({error:'Daily publishing limit reached'},429)
    let data
    try { data = await receive(request) } catch (err) { return json({error:err.message},400) }
    if (!env.FILES && data.files.length) return json({error:'此分享服务尚未启用附件存储，目前仅支持无附件页面。'},400)
    // Without a bucket, store the validated JSON snapshot in the same D1 transaction.
    const snapshot = env.FILES ? id+'/snapshots/'+crypto.randomUUID() : data.raw
    for (const {hash, buffer} of data.files) {
      const path = id+'/files/'+hash
      if (!await env.FILES.head(path)) await env.FILES.put(path,buffer)
    }
    if (env.FILES) await env.FILES.put(snapshot,data.raw)
    const saltKey = data.keepPassword && old ? old.password : data.password ? await passwordKey(id,data.password) : null
    const values = [snapshot, JSON.stringify(data.assets), saltKey, data.days === -1 ? old?.expires ?? null : data.days ? Date.now()+data.days*86400000 : null]
    const result = old
      ? await db.prepare('UPDATE shares SET snapshot=?, assets=?, password=?, expires=?, revision=revision+1 WHERE id=? AND revision=? AND revoked=0').bind(...values,id,old.revision).run()
      : await db.prepare('INSERT OR IGNORE INTO shares(snapshot,assets,password,expires,id,owner,revision) VALUES(?,?,?,?,?,?,1)').bind(...values,id,owner).run()
    if (!result.meta.changes) {
      if (env.FILES) await env.FILES.delete(snapshot)
      return json({error:'Concurrent update; reopen and retry'},409)
    }
    if (env.FILES && old?.snapshot.startsWith(id+'/snapshots/')) waitUntil(env.FILES.delete(old.snapshot))
    waitUntil(db.prepare('DELETE FROM quota WHERE day < ?').bind(new Date().toISOString().slice(0,10)).run())
    return json({published:true})
  }
  const row = await get()
  if (!row || row.revoked || (row.expires && Date.now() >= row.expires)) return unavailable()
  if (route === 'unlock' && !hash && request.method === 'POST') {
    if (!row.password || Number(request.headers.get('content-length') || Infinity)>2048) return unavailable()
    if (!await withinQuota(db,'unlock:'+await digest(ip+':'+id),60)) return json({error:'Too many attempts'},429)
    if (await passwordKey(id,await request.text()) !== row.password) return json({error:'Incorrect password'},403)
    return new Response(null,{status:204,headers:{...headers,'Set-Cookie':'share_access='+ await digest('cookie:'+id+':'+row.password)+'; Path=/api/'+id+'; HttpOnly; SameSite=Strict'+(new URL(request.url).protocol==='https:'?'; Secure':'')}})
  }
  if (!['GET','HEAD'].includes(request.method)) return unavailable()
  if (row.password) {
    const token = await digest('cookie:'+id+':'+row.password)
    if (!(request.headers.get('Cookie') || '').split(/;\s*/).includes('share_access='+token)) return json({error:'Password required'},401)
  }
  if (!route) {
    if (row.snapshot.trimStart().startsWith('{')) {
      return new Response(request.method === 'HEAD' ? null : row.snapshot, {headers:{...headers,'Content-Type':'application/json'}})
    }
    const file = await env.FILES?.get(row.snapshot)
    return file ? new Response(request.method==='HEAD'?null:file.body,{headers:{...headers,'Content-Type':'application/json'}}) : unavailable()
  }
  const mime = route === 'files' && hashPattern.test(hash) && JSON.parse(row.assets)[hash]
  if (!mime || !env.FILES) return unavailable()
  const file = await env.FILES.get(id+'/files/'+hash,{range:request.headers})
  if (!file) return unavailable()
  const h = new Headers({...headers,'Content-Type':mime,'Accept-Ranges':'bytes','Content-Security-Policy':"sandbox; default-src 'none'"})
  const range = file.range
  if (request.headers.has('Range') && range && 'offset' in range && 'length' in range) h.set('Content-Range', 'bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+file.size)
  return new Response(request.method==='HEAD'?null:file.body,{status:h.has('Content-Range')?206:200,headers:h})
}
