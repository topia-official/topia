import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { audioMimeType, videoMimeType } from '../media.js'
import { AssetStore } from '../engine/asset-store.js'
import type { TopiaEngine } from '../engine/workspace-service.js'
import type { ParentTable } from '../types/block.js'
import { parseWorkspaceLink } from '../workspace-link.js'
import { readDatabaseCsv } from './import-csv.js'
import { importPageBody, type ImportedLink } from './import-markdown.js'

export interface WorkspaceImportReport {
  pagesImported: number
  databasesImported: number
  rowsImported: number
  assetsImported: number
  warnings: string[]
}

const uuidSuffix = /(?:^|\s)([0-9a-f]{32})$/i
const mimeTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml',
  webp: 'image/webp', avif: 'image/avif', pdf: 'application/pdf', txt: 'text/plain',
  mp3: 'audio/mpeg', zip: 'application/zip'
}
const stem = (file: string) => basename(file, extname(file))
const displayName = (stem: string) => stem.replace(uuidSuffix, '').trim() || 'Untitled'
const normal = (name: string) => name.trim().normalize('NFC')

interface Folder {
  path: string
  files: string[]
  folders: Folder[]
}

function scan(path: string, files: Set<string>): Folder {
  const folder: Folder = { path, files: [], folders: [] }
  const entries = readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue
    const full = join(path, entry.name)
    if (entry.isDirectory()) folder.folders.push(scan(full, files))
    else if (entry.isFile()) {
      folder.files.push(full)
      files.add(full)
    }
  }
  return folder
}

interface Body {
  file: string
  id: string
  title: string
  rowFields?: Set<string>
}

export function importWorkspaceDirectory(
  engine: TopiaEngine,
  sourceDir: string,
  targetSpaceId?: string
): WorkspaceImportReport {
  const spaces = engine.getSpaces()
  const space = targetSpaceId === undefined ? spaces[0] : spaces.find(s => s.id === targetSpaceId)
  if (!space) throw new Error('Import destination space not found')
  const root = realpathSync(sourceDir)
  const files = new Set<string>()
  const tree = scan(root, files)
  const report: WorkspaceImportReport = { pagesImported: 0, databasesImported: 0, rowsImported: 0, assetsImported: 0, warnings: [] }
  const warnings = new Set<string>()
  const pages = new Map<string, string>()
  const ids = new Map<string, string>()
  const assets = new Map<string, string>()
  const assetIds = new Set<string>()
  const bodies: Body[] = []

  // Only read regular files inventoried beneath the canonical source root.
  // Directory symlinks and file symlinks are never followed during discovery.
  function read(path: string): Buffer {
    if (!files.has(path) || realpathSync(path) !== path) throw new Error('Source file changed during import: ' + relative(root, path))
    return readFileSync(path)
  }

  function register(path: string, id: string) {
    pages.set(path, id)
    const uuid = stem(path).replace(/_all$/i, '').match(uuidSuffix)?.[1]
    if (uuid) ids.set(uuid.toLowerCase(), id)
  }

  function visit(folder: Folder, parentId: string, parentTable: ParentTable, rowBodies = new Map<string, Body>()) {
    const claimed = new Set<Folder>()
    const docs = folder.files.filter(f => /\.(?:md|csv)$/i.test(f))
    const siblings = new Map(docs.map(file => [basename(file).toLowerCase(), file]))
    for (const file of docs) {
      const isCsv = /\.csv$/i.test(file)
      if (isCsv && siblings.has((stem(file) + '_all.csv').toLowerCase())) continue
      const base = isCsv ? stem(file).replace(/_all$/i, '') : stem(file)
      const title = displayName(base)
      const uuid = base.match(uuidSuffix)?.[1]
      const exact = folder.folders.find(f => !claimed.has(f) && normal(basename(f.path)) === normal(base))
      const candidates = folder.folders.filter(f => !claimed.has(f) && (uuid
        ? basename(f.path).toLowerCase().endsWith(uuid.toLowerCase()) || normal(basename(f.path)) === normal(title)
        : normal(displayName(basename(f.path))) === normal(title)))
      const child = exact ?? (candidates.length === 1 ? candidates[0] : undefined)
      if (child) claimed.add(child)
      if (!isCsv) {
        const row = rowBodies.get(file)
        const id = row?.id ?? engine.createPage({ parentId, parentTable, title, author: 'import' }).id
        if (!row) report.pagesImported++
        register(file, id)
        bodies.push(row ?? { file, id, title })
        if (child) visit(child, id, 'block')
        continue
      }

      let csv: ReturnType<typeof readDatabaseCsv>
      try { csv = readDatabaseCsv(read(file).toString('utf8')) }
      catch (error) { throw new Error('Cannot read ' + relative(root, file), { cause: error }) }
      // Exported file cells can contain local paths (sometimes comma-separated).
      // Prefer the whole value when a single filename itself contains a comma.
      for (const prop of Object.values(csv.schema)) {
        if (!['text', 'select', 'multi_select', 'url'].includes(prop.type)) continue
        const fileColumn = /^(?:files?(?: & media)?|attachments?|文件(?:与媒体)?|附件)$/i.test(prop.name.trim())
        const cells = csv.rows.filter(row => row.properties[prop.id] != null)
        if (!cells.length) continue
        const replacements = cells.map(row => {
          const raw = row.properties[prop.id]
          const whole = Array.isArray(raw) ? raw.map(String) : [String(raw)]
          const knownFile = (href: string): boolean => {
            try {
              const path = resolve(dirname(file), decodeURIComponent(href))
              return files.has(path) && !/\.(md|csv)$/i.test(path)
            } catch { return false }
          }
          const urls = whole.flatMap(value => knownFile(value) ? [value] : value.split(/,\s+/))
          if (!urls.every(url => knownFile(url) || (fileColumn && /^https?:\/\//i.test(url)))) return undefined
          return { row, urls }
        })
        if (!replacements.every(cell => cell !== undefined)) continue
        prop.type = 'files'
        delete prop.options
        for (const { row, urls } of replacements) row.properties[prop.id] = urls.map(url => link(file, url).value)
      }
      const input = { parentId, parentTable, name: title, schema: csv.schema, author: 'import' as const }
      const db = engine.createDatabase(input)
      report.databasesImported++
      register(file, db.block.id)
      const alias = siblings.get((base + '.csv').toLowerCase())
      if (alias) register(alias, db.block.id)
      const rowFiles = new Map<string, string[]>()
      const rowTitles = new Set(csv.rows.map(row => normal(row.title)))
      for (const md of (child?.files ?? []).filter(p => /\.md$/i.test(p))) {
        let name = normal(displayName(stem(md)))
        // Filesystem-unsafe or long row titles can survive only in the H1.
        if (!rowTitles.has(name)) {
          const heading = read(md).toString('utf8').trimStart().match(/^#\s+([^\r\n]+)/)
          if (heading) name = normal(heading[1])
        }
        const group = rowFiles.get(name) ?? []
        group.push(md)
        rowFiles.set(name, group)
      }
      const assigned = new Map<string, Body>()
      const rowFields = new Set(Object.values(csv.schema).map(p => p.name))
      for (const record of csv.rows) {
        const row = engine.createDatabaseRow(db.collection.id, record.properties, record.title, 'import')
        report.rowsImported++
        const candidates = rowFiles.get(normal(record.title))
        if (candidates && candidates.length > 1) warnings.add('Ambiguous row body in ' + relative(root, file) + ': ' + record.title)
        const md = candidates?.shift()
        if (md) assigned.set(md, { file: md, id: row.id, title: record.title, rowFields })
      }
      if (child) visit(child, db.block.id, 'block', assigned)
    }
    for (const nested of folder.folders) if (!claimed.has(nested)) visit(nested, parentId, parentTable)
  }

  function link(file: string, href: string): ImportedLink {
    const raw = href.trim()
    const missing = (): ImportedLink => {
      warnings.add('Unresolved link in ' + relative(root, file) + ': ' + raw)
      return { kind: 'missing', value: raw }
    }
    if (/^https?:\/\/(?:www\.)?notion\.(?:so|com)\//i.test(raw)) {
      const uuid = raw.split(/[?#]/, 1)[0].match(/([a-f0-9]{32})\/?$/i)?.[1]
      const id = uuid && ids.get(uuid.toLowerCase())
      if (id) return { kind: 'page', value: id }
    }
    if (/^(?:https?:\/\/|mailto:|tel:|#)/i.test(raw)) return { kind: 'url', value: raw }
    const local = parseWorkspaceLink(raw)
    if (local && !local.blockId && engine.resolveWorkspaceLink(raw)) return { kind: 'page', value: local.pageId }
    let dest: string
    try { dest = decodeURIComponent(raw.split(/[?#]/, 1)[0]) }
    catch { return missing() }
    if (!dest || /^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(dest)) return missing()
    const path = resolve(dirname(file), dest)
    const rel = relative(root, path)
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) return missing()
    const page = pages.get(path)
    if (page) return { kind: 'page', value: page }
    if (!files.has(path)) return missing()
    const filename = basename(path)
    const mimeType = audioMimeType(filename) ?? videoMimeType(filename) ?? mimeTypes[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream'
    let url = assets.get(path)
    if (!url) {
      const asset = engine.putAsset({ author: 'import', filename, mimeType, data: read(path) })
      url = AssetStore.getProtocolUrl(asset.id)
      assets.set(path, url)
      assetIds.add(asset.id)
    }
    return { kind: 'asset', value: url, mimeType }
  }

  // Allocate every page and row before resolving links so forward and mutual
  // references use the same IDs as references to previously visited pages.
  engine.tx.runImport(() => {
    visit(tree, space.id, 'space')
    for (const body of bodies) {
      const markdown = read(body.file).toString('utf8')
      importPageBody(engine, body.id, markdown, href => link(body.file, href), { title: body.title, rowFields: body.rowFields })
    }
  })
  report.assetsImported = assetIds.size
  report.warnings = [...warnings]
  return report
}
