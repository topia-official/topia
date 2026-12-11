import { createServer } from 'node:http'
import { createHash, pbkdf2Sync, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const DATA_DIR = resolve(process.env.DATA_DIR || join(__dirname, 'data'))
const DIST_DIR = resolve(process.env.DIST_DIR || join(__dirname, 'dist'))
const PUBLISH_TOKEN = (process.env.PUBLISH_TOKEN || '').trim()
const DAILY_LIMIT = Number(process.env.DAILY_PUBLISH_LIMIT || 30)

const MB = 1024 * 1024
const hashPattern = /^[a-f0-9]{64}$/
const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const allowedMime = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/(mpeg|wav|ogg|mp4)|video\/(mp4|webm|quicktime))$/

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8'
}

mkdirSync(join(DATA_DIR, 'files'), { recursive: true })
mkdirSync(join(DATA_DIR, 'snapshots'), { recursive: true })

const db = new DatabaseSync(join(DATA_DIR, 'shares.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS shares (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    snapshot TEXT NOT NULL,
    assets TEXT NOT NULL,
    password TEXT,
    expires INTEGER,
    revoked INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS quota (
    day TEXT NOT NULL,
    subject TEXT NOT NULL,
    used INTEGER NOT NULL,
    PRIMARY KEY (day, subject)
  );
`)

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function safeEqualHex(a, b) {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

function canPublish(authHeader) {
  if (!PUBLISH_TOKEN) return false
  return safeEqualHex(sha256(authHeader || ''), sha256('Bearer ' + PUBLISH_TOKEN))
}

function passwordKey(id, password) {
  return pbkdf2Sync(password, id, 100000, 32, 'sha256').toString('hex')
}

function withinQuota(subject, limit) {
  const day = new Date().toISOString().slice(0, 10)
  const stmt = db.prepare('INSERT INTO quota VALUES(?,?,1) ON CONFLICT(day,subject) DO UPDATE SET used=used+1 WHERE used < ?')
  const info = stmt.run(day, subject, limit)
  return Boolean(info.changes)
}

function matchesMediaHeader(buffer, mime) {
  const bytes = new Uint8Array(buffer)
  const ascii = (start, size) => String.fromCharCode(...bytes.subarray(start, start + size))
  const hex = (slice) => Buffer.from(slice).toString('hex')
  switch (mime) {
    case 'image/png': return hex(bytes.slice(0, 8)) === '89504e470d0a1a0a'
    case 'image/jpeg': return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    case 'image/gif': return ['GIF87a', 'GIF89a'].includes(ascii(0, 6))
    case 'image/webp': return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP'
    case 'application/pdf': return ascii(0, 5) === '%PDF-'
    case 'audio/wav': return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE'
    case 'audio/mpeg': return ascii(0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 224) === 224)
    case 'audio/ogg': return ascii(0, 4) === 'OggS'
    case 'video/webm': return hex(bytes.slice(0, 4)) === '1a45dfa3'
    case 'audio/mp4':
    case 'video/mp4':
    case 'video/quicktime': return ascii(4, 4) === 'ftyp'
    default: return false
  }
}

function sendJson(res, data, status = 200, extraHeaders = {}) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders
  })
  res.end(body)
}

async function readBodyBuffer(req, maxBytes) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) throw new Error('Upload too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function parsePublishForm(req) {
  const contentType = req.headers['content-type'] || ''
  const body = await readBodyBuffer(req, 21 * MB)
  const webReq = new Request('http://localhost/upload', {
    method: 'PUT',
    headers: { 'content-type': contentType },
    body
  })
  const form = await webReq.formData()
  const raw = form.get('snapshot')
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > MB) throw new Error('Invalid snapshot size')
  const doc = JSON.parse(raw)
  if (doc?.version !== 1 || typeof doc.title !== 'string' || !Array.isArray(doc.body)) throw new Error('Invalid snapshot')

  const hashes = new Set()
  let nodes = 0
  function check(list, depth) {
    if (!Array.isArray(list) || depth > 100) throw new Error('Invalid nesting')
    for (const node of list) {
      if (!node || typeof node.kind !== 'string' || ++nodes > 50000) throw new Error('Invalid content')
      if ((node.text !== undefined && typeof node.text !== 'string') || (node.href !== undefined && typeof node.href !== 'string')) {
        throw new Error('Invalid text')
      }
      if (node.asset) {
        if (!hashPattern.test(node.asset)) throw new Error('Invalid asset')
        hashes.add(node.asset)
      }
      if (node.children) check(node.children, depth + 1)
    }
  }
  check(doc.body, 0)

  const assets = {}
  const files = []
  let bytes = Buffer.byteLength(raw)
  if (hashes.size > 100) throw new Error('Maximum 100 attachments per page')

  for (const hash of hashes) {
    const file = form.get(hash)
    if (!file || typeof file === 'string' || !allowedMime.test(file.type) || file.size > 5 * MB) {
      throw new Error('Unsupported attachment or file exceeds 5 MB')
    }
    bytes += file.size
    if (bytes > 20 * MB) throw new Error('Page exceeds 20 MB')
    const buffer = Buffer.from(await file.arrayBuffer())
    if (!matchesMediaHeader(buffer, file.type)) throw new Error('Attachment contents do not match the media type')
    if (sha256(buffer) !== hash) throw new Error('Attachment checksum mismatch')
    assets[hash] = file.type
    files.push({ hash, buffer })
  }

  const days = Number(form.get('days') ?? 0)
  if (![-1, 0, 7, 30, 90].includes(days)) throw new Error('Invalid expiry')
  const password = form.get('password')
  if (typeof password !== 'string' || password.length > 256) throw new Error('Invalid password')
  return { raw, files, assets, days, password, keepPassword: form.get('keepPassword') === 'true' }
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim()
  return req.socket.remoteAddress || 'local'
}

function serveStaticFile(res, filePath) {
  if (!existsSync(filePath)) return false
  const stat = statSync(filePath)
  if (!stat.isFile()) return false
  const ext = extname(filePath).toLowerCase()
  res.writeHead(200, {
    'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff'
  })
  createReadStream(filePath).pipe(res)
  return true
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    const pathname = url.pathname

    if (pathname.startsWith('/api/')) {
      const parts = pathname.slice('/api/'.length).split('/').filter(Boolean)
      const [id, route, hash, extra] = parts

      if (id === 'connection' && !route && req.method === 'GET') {
        if (!canPublish(req.headers.authorization)) return sendJson(res, { error: 'Invalid publishing key' }, 403)
        db.prepare('SELECT id FROM shares LIMIT 0').all()
        return sendJson(res, { service: 'topia-share', attachments: true })
      }

      if (!id || !uuidV4Pattern.test(id) || extra) {
        return sendJson(res, { error: 'Unavailable' }, 404)
      }

      const getRow = () => db.prepare('SELECT * FROM shares WHERE id = ?').get(id)
      const ip = getClientIp(req)

      if (!route && (req.method === 'PUT' || req.method === 'DELETE')) {
        const key = String(req.headers['x-share-owner'] || '')
        if (!hashPattern.test(key)) return sendJson(res, { error: 'This share is unavailable.' }, 404)
        if (req.method === 'PUT' && !canPublish(req.headers.authorization)) {
          return sendJson(res, { error: '发布密钥无效，请检查分享服务配置。' }, 403)
        }
        const owner = sha256(key)
        const old = getRow()
        if (old && old.owner !== owner) return sendJson(res, { error: 'This share is unavailable.' }, 404)

        if (req.method === 'DELETE') {
          if (old) {
            db.prepare("UPDATE shares SET revoked = 1, snapshot = '', assets = '{}' WHERE id = ? AND owner = ?").run(id, owner)
            rmSync(join(DATA_DIR, 'files', id), { recursive: true, force: true })
            rmSync(join(DATA_DIR, 'snapshots', `${id}.json`), { force: true })
          }
          return sendJson(res, { revoked: true })
        }

        if (old?.revoked) return sendJson(res, { error: 'Share revoked' }, 410)
        const device = String(req.headers['x-share-device'] || '')
        if (!hashPattern.test(device)) return sendJson(res, { error: 'Invalid publishing device' }, 400)
        if (!withinQuota('publish-ip:' + sha256(ip), DAILY_LIMIT) || !withinQuota('publish-device:' + device, DAILY_LIMIT)) {
          return sendJson(res, { error: 'Daily publishing limit reached' }, 429)
        }

        let data
        try {
          data = await parsePublishForm(req)
        } catch (err) {
          return sendJson(res, { error: err instanceof Error ? err.message : 'Invalid upload' }, 400)
        }

        if (data.files.length) {
          const shareFilesDir = join(DATA_DIR, 'files', id)
          mkdirSync(shareFilesDir, { recursive: true })
          for (const { hash: fileHash, buffer } of data.files) {
            const target = join(shareFilesDir, fileHash)
            if (!existsSync(target)) writeFileSync(target, buffer)
          }
        }

        const snapshotPath = join(DATA_DIR, 'snapshots', `${id}.json`)
        writeFileSync(snapshotPath, data.raw, 'utf8')

        const saltKey = data.keepPassword && old ? old.password : data.password ? passwordKey(id, data.password) : null
        const expires = data.days === -1 ? (old?.expires ?? null) : data.days ? Date.now() + data.days * 86400000 : null
        const info = old
          ? db.prepare('UPDATE shares SET snapshot = ?, assets = ?, password = ?, expires = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND revoked = 0')
              .run(`snapshots/${id}.json`, JSON.stringify(data.assets), saltKey, expires, id, old.revision)
          : db.prepare('INSERT OR IGNORE INTO shares(snapshot, assets, password, expires, id, owner, revision) VALUES(?,?,?,?,?,?,1)')
              .run(`snapshots/${id}.json`, JSON.stringify(data.assets), saltKey, expires, id, owner)

        if (!info.changes) return sendJson(res, { error: 'Concurrent update; reopen and retry' }, 409)
        db.prepare('DELETE FROM quota WHERE day < ?').run(new Date().toISOString().slice(0, 10))
        return sendJson(res, { published: true })
      }

      const row = getRow()
      if (!row || row.revoked || (row.expires && Date.now() >= row.expires)) {
        return sendJson(res, { error: 'This share is unavailable.' }, 404)
      }

      if (route === 'unlock' && !hash && req.method === 'POST') {
        if (!row.password) return sendJson(res, { error: 'This share is unavailable.' }, 404)
        if (!withinQuota('unlock:' + sha256(ip + ':' + id), 60)) return sendJson(res, { error: 'Too many attempts' }, 429)
        const rawPassword = (await readBodyBuffer(req, 2048)).toString('utf8')
        if (!safeEqualHex(passwordKey(id, rawPassword), row.password)) {
          return sendJson(res, { error: 'Incorrect password' }, 403)
        }
        const isHttps = req.headers['x-forwarded-proto'] === 'https'
        const cookieToken = sha256(`cookie:${id}:${row.password}`)
        res.writeHead(204, {
          'Cache-Control': 'private, no-store',
          'Set-Cookie': `share_access=${cookieToken}; Path=/api/${id}; HttpOnly; SameSite=Strict${isHttps ? '; Secure' : ''}`
        })
        return res.end()
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, { error: 'This share is unavailable.' }, 404)
      }

      if (row.password) {
        const expected = 'share_access=' + sha256(`cookie:${id}:${row.password}`)
        const cookies = String(req.headers.cookie || '').split(/;\s*/)
        if (!cookies.includes(expected)) return sendJson(res, { error: 'Password required' }, 401)
      }

      if (!route) {
        const snapshotFile = join(DATA_DIR, row.snapshot)
        if (!existsSync(snapshotFile)) return sendJson(res, { error: 'This share is unavailable.' }, 404)
        const content = readFileSync(snapshotFile)
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer'
        })
        return res.end(req.method === 'HEAD' ? undefined : content)
      }

      const assetsMap = JSON.parse(row.assets || '{}')
      const mime = route === 'files' && hash && hashPattern.test(hash) ? assetsMap[hash] : null
      if (!mime) return sendJson(res, { error: 'This share is unavailable.' }, 404)
      const assetPath = join(DATA_DIR, 'files', id, hash)
      if (!existsSync(assetPath)) return sendJson(res, { error: 'This share is unavailable.' }, 404)

      const stat = statSync(assetPath)
      const rangeHeader = req.headers.range
      const baseHeaders = {
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "sandbox; default-src 'none'"
      }

      if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
        const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-')
        const start = startStr ? Number(startStr) : 0
        const end = endStr ? Math.min(Number(endStr), stat.size - 1) : stat.size - 1
        if (start <= end && start < stat.size) {
          res.writeHead(206, {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Content-Length': String(end - start + 1)
          })
          return req.method === 'HEAD' ? res.end() : createReadStream(assetPath, { start, end }).pipe(res)
        }
      }

      res.writeHead(200, { ...baseHeaders, 'Content-Length': String(stat.size) })
      return req.method === 'HEAD' ? res.end() : createReadStream(assetPath).pipe(res)
    }

    // Serve built Web Viewer static assets & SPA fallback for /s/:id
    const safeRel = pathname.replace(/^\/+/, '')
    const candidate = resolve(DIST_DIR, safeRel)
    if (safeRel && candidate.startsWith(DIST_DIR) && serveStaticFile(res, candidate)) return
    const indexHtml = join(DIST_DIR, 'index.html')
    if (serveStaticFile(res, indexHtml)) return
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not found. Run `npm run build` in apps/share first.')
  } catch (err) {
    console.error('[topia-share] request error:', err)
    sendJson(res, { error: 'Internal server error' }, 500)
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[topia-share] listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`)
  if (!PUBLISH_TOKEN) {
    console.warn('[topia-share] WARNING: PUBLISH_TOKEN is not set; publishing endpoints will reject requests.')
  }
})
