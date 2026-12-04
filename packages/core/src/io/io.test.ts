import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync
} from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import {
  createWorkspaceBackup, exportPageToMarkdown, exportWorkspaceToDirectory, importWorkspaceDirectory,
  bookmarkBlockUrl, TopiaEngine, pageLinkTarget, richTextToPlainText, type BlockRecord
} from '../index.js'

describe('portable workspace I/O', () => {
  let dir: string
  let engine: TopiaEngine

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-io-'))
    engine = new TopiaEngine({ workspaceDir: join(dir, 'work') })
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('remaps a standalone page link without consuming the actual child page placement', () => {
    const space = engine.getSpaces()[0]
    const source = engine.createPage({ parentId: space.id, parentTable: 'space', title: '入口' })
    const label = '实验 [归档]'
    const target = engine.createPage({ parentId: source.id, parentTable: 'block', title: label })
    engine.createBlock({ parentId: source.id, beforeId: target.id, type: 'link_to_page',
      properties: { title: [[label, [['p', target.id, label]]]] } })
    engine.createBlock({ parentId: source.id, type: 'text', title: '后续正文' })

    const exported = exportWorkspaceToDirectory(engine, join(dir, 'linked-pages'))
    const restored = new TopiaEngine({ workspaceDir: join(dir, 'restored-links') })
    try {
      expect(importWorkspaceDirectory(restored, exported.outputDir).warnings).toEqual([])
      const page = restored.getPageTree().find(item => item.title === '入口')!
      expect(page.children.map(child => child.title)).toEqual([label])
      const child = page.children[0]
      expect(child.id).not.toBe(target.id)
      const { root, blocks } = restored.getBlockSubtree(page.id)!
      const [reference, owned, trailing] = root.content.map(id => blocks[id])
      expect(reference.type).toBe('link_to_page')
      expect(pageLinkTarget(reference.properties.title)).toBe(child.id)
      expect(owned).toMatchObject({ type: 'page', id: child.id, parent_id: page.id })
      expect(richTextToPlainText(trailing.properties.title)).toBe('后续正文')
      expect(restored.getBacklinks(child.id)).toMatchObject([{ id: page.id, blockId: reference.id }])
      expect(restored.search(label, 10, { titleOnly: true }).map(hit => hit.pageId)).toEqual([child.id])
    } finally {
      restored.close()
    }

    const single = join(dir, 'single-page')
    mkdirSync(single)
    writeFileSync(join(single, '入口.md'), exportPageToMarkdown(engine, source.id)
      .replaceAll('topia://', 'localnotion://').replace('<!-- topia:link_to_page -->', '<!-- localnotion:link_to_page -->'))
    expect(importWorkspaceDirectory(engine, single)).toMatchObject({ pagesImported: 1, warnings: [] })
    const copy = engine.getPageTree().find(item => item.title === '入口' && item.id !== source.id)!
    expect(copy.children).toEqual([])
    const first = engine.getBlock(engine.getBlock(copy.id)!.content[0])
    expect(first?.type).toBe('link_to_page')
    expect(pageLinkTarget(first?.properties.title)).toBe(target.id)
  })

  it('exports previously stored asset and page URLs using Topia or a relative path', () => {
    const parentId = engine.getSpaces()[0].id
    const page = engine.createPage({ parentId, parentTable: 'space', title: 'Source' })
    const target = engine.createPage({ parentId, parentTable: 'space', title: 'Target' })
    const asset = engine.putAsset({ filename: 'picture.png', mimeType: 'image/png', data: Uint8Array.of(1, 2) })
    engine.createBlock({ parentId: page.id, type: 'image', properties: { source: [['localnotion-asset://' + asset.id]] } })
    engine.createBlock({ parentId: page.id, type: 'text', properties: { title: [['Open', [['a', 'localnotion://' + target.id]]]] } })
    const markdown = exportPageToMarkdown(engine, page.id)
    expect(markdown).toContain('topia-asset://' + asset.id)
    expect(markdown).toContain('[Open](topia://' + target.id + ')')
    const exported = exportWorkspaceToDirectory(engine, join(dir, 'branded-export'))
    const document = readFileSync(join(exported.outputDir, 'Source.md'), 'utf8')
    expect(document).toContain('assets/picture.png')
    expect(document).toContain('[Open](Target.md)')
  })

  it('preserves a web bookmark and its URL query through Markdown export and import', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({ parentId: space.id, parentTable: 'space', title: '网页索引' })
    const href = 'https://fieldnotes.example/guide?view=full&lang=zh'
    const label = '记录 [指南] & 示例'
    engine.createBlock({ parentId: page.id, type: 'bookmark', properties: { title: [[label, [['a', href]]]] } })
    const markdown = exportPageToMarkdown(engine, page.id)
    expect(markdown).toContain('](https://fieldnotes.example/guide?view=full&amp;lang=zh) <!-- topia:bookmark -->')
    expect(engine.search('fieldnotes').some(hit => hit.pageId === page.id)).toBe(true)
    const source = join(dir, 'web-bookmarks')
    mkdirSync(source)
    writeFileSync(join(source, '网页索引.md'), markdown)
    expect(importWorkspaceDirectory(engine, source).warnings).toEqual([])
    const copy = engine.getPageTree().find(entry => entry.title === '网页索引' && entry.id !== page.id)!
    const bookmark = engine.getBlock(engine.getBlock(copy.id)!.content[0])!
    expect(bookmark.type).toBe('bookmark')
    expect(richTextToPlainText(bookmark.properties.title)).toBe(label)
    expect(bookmarkBlockUrl(bookmark)).toBe(href)
  })

  it('imports a Markdown and CSV directory, exports navigable documents, and restores the live WAL snapshot', () => {
    const source = join(dir, 'source')
    const hubName = '产品 Docs ' + 'a'.repeat(32)
    const childName = 'Review ' + 'b'.repeat(32)
    const databaseName = 'Tasks ' + 'c'.repeat(32)
    const itemName = 'Ship ' + 'd'.repeat(32)
    const hubDir = join(source, hubName)
    const rowDir = join(hubDir, databaseName)
    mkdirSync(rowDir, { recursive: true })
    writeFileSync(join(source, hubName + '.md'), '# 产品 Docs\n\n入口说明\n')
    writeFileSync(join(hubDir, childName + '.md'), [
      '# Review', '', '## 设计', '', '- [x] 验收', '', '> 引用段落', '', '1. 第一步', '',
      '~~~js', 'const x = 1', '~~~', '', '$$', 'x^2', '$$', '', '---', '',
      '![diagram](design%20image.png)', '', '[Brief](brief.pdf)', '', '[Recording](memo.m4a)'
    ].join('\n'))
    const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    writeFileSync(join(hubDir, 'design image.png'), image)
    writeFileSync(join(hubDir, 'brief.pdf'), '%PDF-1.4')
    writeFileSync(join(hubDir, 'memo.m4a'), 'Audio attachment fixture')
    writeFileSync(join(hubDir, databaseName + '.csv'), [
      '\ufeffName,Done,Effort,Due,Website,Status,Tags,Notes,Attachments',
      'Ship,TRUE,2,2026-11-29,https://example.com,Ready,"Design, Build","line one',
      'line two, ""quoted""",brief.pdf',
      'Draft,FALSE,3,2026-12-01,https://example.org,Ready,Build,Follow-up'
    ].join('\r\n'))
    writeFileSync(join(rowDir, itemName + '.md'), '# Ship\n\n数据库行正文\n')

    const report = importWorkspaceDirectory(engine, source)
    expect(report).toMatchObject({ pagesImported: 2, databasesImported: 1, rowsImported: 2, assetsImported: 3 })
    const hub = engine.getPageTree().find(p => p.title === '产品 Docs')!
    const child = hub.children.find(p => p.title === 'Review')!
    const db = hub.children.find(p => p.title === 'Tasks')!
    expect([child.type, db.type]).toEqual(['page', 'collection_view_page'])
    const bundle = engine.getDatabaseBundle(engine.getBlock(db.id)!.format.collection_id!)!
    expect(bundle.rows).toHaveLength(2)
    const field = (name: string) => Object.values(bundle.collection.schema).find(p => p.name === name)!
    expect(field('Done').type).toBe('checkbox')
    expect(field('Effort').type).toBe('number')
    expect(field('Due').type).toBe('date')
    expect(field('Website').type).toBe('url')
    expect(field('Status').type).toBe('select')
    expect(field('Tags').type).toBe('multi_select')
    expect(field('Notes').type).toBe('text')
    const row = bundle.rows.find(r => richTextToPlainText(r.properties.title) === 'Ship')!
    expect(field('Attachments').type).toBe('files')
    expect(row.properties[field('Attachments').id]).toEqual([expect.stringMatching(/^topia-asset:/)])
    expect(row.properties[field('Effort').id]).toBe(2)
    expect(row.properties[field('Notes').id]).toMatch(/line two, "quoted"/)
    expect(engine.search('数据库行正文')[0]?.pageId).toBe(row.id)
    const blocks = Object.values(engine.getBlockSubtree(child.id)!.blocks)
    expect(blocks.map(b => b.type)).toEqual(expect.arrayContaining([
      'sub_header', 'to_do', 'quote', 'numbered_list', 'code', 'equation', 'divider', 'image', 'pdf', 'audio'
    ]))
    const audioId = blocks.find(b => b.type === 'audio')!.format.display_source!.split('://')[1]
    expect(engine.getAsset(audioId)?.mime_type).toBe('audio/mp4')
    const imageId = blocks.find(b => b.type === 'image')!.format.display_source!.split('://')[1]
    expect(readFileSync(engine.resolveAssetFilePath(imageId)!.filePath)).toEqual(image)
    expect(engine.getAsset(imageId)?.author).toBe('import')
    const history = engine.getPageHistory(hub.id)
    expect(history.length).toBeGreaterThan(0)
    expect(history.every(tx => tx.author === 'import')).toBe(true)
    expect(exportPageToMarkdown(engine, child.id)).toContain('- [x] 验收')
    expect(exportPageToMarkdown(engine, db.id)).toMatch(/\|.*Effort.*\|/)

    const output = join(dir, 'markdown')
    const result = exportWorkspaceToDirectory(engine, output)
    const markdown = readdirSync(result.outputDir, { recursive: true, encoding: 'utf8' })
      .filter(path => extname(path) === '.md')
    expect(markdown).toHaveLength(result.pagesExported)
    expect(result.assetsExported).toBe(3)
    const docs = markdown.map(path => ({ path: join(output, path), text: readFileSync(join(output, path), 'utf8') }))
    const review = docs.find(doc => doc.text.includes('验收') && doc.text.includes('design')) ??
      docs.find(doc => doc.text.includes('验收'))!
    expect(review.text).not.toContain('topia-asset://')
    expect(docs.some(doc => doc.text.includes('数据库行正文'))).toBe(true)
    const imageLink = /!\[[^\]]*\]\(<?([^)>]+)>?\)/.exec(review.text)!
    const exportedAsset = resolve(dirname(review.path), decodeURIComponent(imageLink[1]))
    expect(readFileSync(exportedAsset)).toEqual(image)

    const snapshot = createWorkspaceBackup(engine)
    expect(basename(snapshot.backupDir)).toBe('backup-' + snapshot.timestamp)
    engine.updateBlockProperties(row.id, { title: [['changed later']] })
    const restored = new TopiaEngine({ workspaceDir: snapshot.backupDir })
    try {
      expect(restored.getBlock(row.id)?.properties.title).toEqual([['Ship']])
      expect(readFileSync(restored.resolveAssetFilePath(imageId)!.filePath)).toEqual(image)
      expect(restored.getPageHistory(hub.id).map(tx => tx.id)).toEqual(history.map(tx => tx.id))
    } finally {
      restored.close()
    }
  })

  it('imports nested Markdown disclosures and video attachments while preserving normal quotes', () => {
    const source = join(dir, 'media')
    mkdirSync(source)
    writeFileSync(join(source, '媒体.md'), [
      '# 媒体', '', '<details open><summary><h2>工作流程</h2></summary>', '',
      '- 第一项', '  1. 子任务', '', '<details>', '<summary><h4>四级折叠</h4></summary>', '',
      '[录屏](clip.mov)', '</details>', '</details>', '',
      '> 充电菜单', '  1. 打坐', '  2. 读书', '', '> 正常引用', '', '#### 后续章节', '', '后续正文'
    ].join('\n'))
    writeFileSync(join(source, 'clip.mov'), 'video fixture')

    const report = importWorkspaceDirectory(engine, source)
    expect(report).toMatchObject({ pagesImported: 1, assetsImported: 1, warnings: [] })
    const page = engine.getPageTree().find(p => p.title === '媒体')!
    const { root, blocks } = engine.getBlockSubtree(page.id)!
    const [workflow, menu, quote, heading, trailing] = root.content.map(id => blocks[id])
    expect(workflow).toMatchObject({ type: 'toggle_header_2', format: { toggle_collapsed: false } })
    const [list, child] = workflow.content.map(id => blocks[id])
    expect(blocks[list.content[0]].type).toBe('numbered_list')
    expect(child).toMatchObject({ type: 'toggle_header_4', format: { toggle_collapsed: true } })
    const video = blocks[child.content[0]]
    expect(video.type).toBe('video')
    expect(engine.getAsset(video.format.display_source!.split('://')[1])?.mime_type).toBe('video/quicktime')
    expect(menu).toMatchObject({ type: 'toggle', properties: { title: [['充电菜单']] } })
    expect(menu.content.map(id => blocks[id].properties.title)).toEqual([[['打坐']], [['读书']]])
    expect(quote.type).toBe('quote')
    expect(heading.type).toBe('heading_4')
    expect(trailing.properties.title).toEqual([['后续正文']])
    const markdown = exportPageToMarkdown(engine, page.id)
    expect(markdown).toContain('#### 后续章节')
    expect(markdown).toContain('<h4>四级折叠</h4>')
  })

  it('exports numbered points across bullet details with independent nested and new lists', () => {
    const page = engine.createPage({ parentTable: 'space', parentId: engine.getSpaces()[0].id, title: 'Response' })
    const add = (type: BlockRecord['type'], title: string, parentId = page.id) =>
      engine.createBlock({ parentId, type, title }).id
    const first = add('numbered_list', 'Motivation')
    add('numbered_list', 'Prior work', first)
    add('bulleted_list', 'Detail')
    add('numbered_list', 'Evaluation')
    add('bulleted_list', 'Detail')
    add('text', 'Examples')
    add('text', 'Details')
    add('numbered_list', 'Comparisons')
    add('divider', '')
    add('numbered_list', 'Follow-up')
    expect(exportPageToMarkdown(engine, page.id).split('\n').filter(line => /^\s*\d+\./.test(line)))
      .toEqual(['1. Motivation', '   1. Prior work', '2. Evaluation', '3. Comparisons', '1. Follow-up'])
  })

  it('reclaims the list below an existing toggle marker in a single undoable edit', () => {
    const page = engine.createPage({ parentTable: 'space', parentId: engine.getSpaces()[0].id, title: 'Old imports' })
    const marker = engine.createBlock({ parentId: page.id, type: 'text', properties: { title: [['> '], ['充电菜单', [['b']]]] } })
    const list = engine.createBlock({ parentId: page.id, type: 'bulleted_list', title: '特殊类' })
    const nested = engine.createBlock({ parentId: list.id, type: 'numbered_list', title: '打坐' })
    const sibling = engine.createBlock({ parentId: page.id, type: 'text', title: '后续编辑' })

    expect(engine.convertLiteralToggle(marker.id)).toMatchObject({
      type: 'toggle', content: [list.id], format: { toggle_collapsed: true }, properties: { title: [['充电菜单', [['b']]]] }
    })
    expect(engine.getBlock(nested.id)?.parent_id).toBe(list.id)
    expect(engine.getBlock(sibling.id)?.parent_id).toBe(page.id)
    engine.undo()
    expect(engine.getBlock(marker.id)?.properties.title).toEqual(marker.properties.title)
    expect(engine.getBlock(list.id)?.parent_id).toBe(page.id)
  })

  it('rolls back partial imports and retries a repaired directory as one undoable transaction', () => {
    const source = join(dir, 'broken')
    mkdirSync(source)
    writeFileSync(join(source, 'A.md'), '# A\n\nfirst')
    writeFileSync(join(source, 'Z.csv'), 'Name,Note\nRow,"unfinished')
    const pagesBefore = engine.getSpaces()[0].pages
    const latest = engine.getRecentTransactions(1)[0].id
    const events: string[] = []
    engine.subscribe(event => events.push(event.transactionId))
    expect(() => importWorkspaceDirectory(engine, source)).toThrow()
    expect(engine.getSpaces()[0].pages).toEqual(pagesBefore)
    expect(engine.getRecentTransactions(1)[0].id).toBe(latest)
    expect(events).toEqual([])
    writeFileSync(join(source, 'Z.csv'), 'Name,Note\nRow,Completed')
    expect(importWorkspaceDirectory(engine, source)).toMatchObject({ pagesImported: 1, databasesImported: 1 })
    expect(events).toHaveLength(1)
    engine.undo()
    expect(engine.getSpaces()[0].pages).toEqual(pagesBefore)
    engine.redo()
    expect(engine.search('Row')).toHaveLength(1)
  })

  it('preserves the ordered contents of columns, mirrors and toggles when exporting into an occupied directory', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({ parentTable: 'space', parentId: space.id, title: 'Layout' })
    const columns = engine.createBlock({ parentId: page.id, type: 'column_list' })
    const column = engine.createBlock({ parentId: columns.id, type: 'column', format: { column_ratio: 0.4 } })
    const synced = engine.createBlock({ parentId: column.id, type: 'synced_block' })
    engine.createBlock({ parentId: synced.id, type: 'callout', title: 'Original words', format: { page_icon: '💡' } })
    const toggle = engine.createBlock({ parentId: page.id, type: 'toggle', title: 'Details' })
    engine.createSyncedReference(synced.id, toggle.id)
    engine.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, withExamples: true, name: 'Inline items' })
    const md = exportPageToMarkdown(engine, page.id)
    expect(md.match(/Original words/g)).toHaveLength(2)
    expect(md).toContain('data-ratio="0.4"')
    expect(md).toContain(synced.id)
    expect(md).toContain('<summary>')
    expect(md).toContain('Inline items')
    expect(md).toMatch(/\|.*Status.*\|/)
    const occupied = join(dir, 'occupied')
    mkdirSync(occupied)
    writeFileSync(join(occupied, 'Layout.md'), 'keep me')
    const result = exportWorkspaceToDirectory(engine, occupied)
    expect(readFileSync(join(occupied, 'Layout.md'), 'utf8')).toBe('keep me')
    expect(readFileSync(join(result.outputDir, 'Layout.md'), 'utf8')).toContain('Original words')
  })

  it('exports each linked table in its own row and column order, retaining hidden content', () => {
    const space = engine.getSpaces()[0]
    const makePage = (title: string) => engine.createPage({parentId: space.id, parentTable: 'space', title})
    const owner = makePage('Source')
    const linked = makePage('Linked')
    const {collection, view} = engine.createDatabase({parentId: owner.id, parentTable: 'block', inline: true})
    engine.addDatabaseProperty(collection.id, {id:'note', name:'Note', type:'text'})
    const a = engine.createDatabaseRow(collection.id, {note:'First detail'}, 'First row')
    const b = engine.createDatabaseRow(collection.id, {note:'Second detail'}, 'Second row')
    engine.createLinkedDatabaseView(collection.id, linked.id)
    engine.updateDatabaseView(view.id, {format: {...view.format, properties:[
      {property:'note', visible:false}, {property:'title', visible:true}
    ]}})
    engine.moveTableRow(view.id, b.id, a.id, 'before')
    const text = exportPageToMarkdown(engine, owner.id)
    expect(text).toContain('| Note | Name |')
    expect(text).toContain('Second detail')
    expect(text.indexOf('[Second row]')).toBeLessThan(text.indexOf('[First row]'))
    const other = exportPageToMarkdown(engine, linked.id)
    expect(other).toContain('| Name | Note |')
    expect(other.indexOf('[First row]')).toBeLessThan(other.indexOf('[Second row]'))
  })

  it('attributes history to owners at commit time through moves, permanent deletion, and legacy migration', () => {
    const space = engine.getSpaces()[0]
    const page = (title: string) => engine.createPage({ parentTable: 'space', parentId: space.id, title })
    const a = page('A')
    const b = page('B')
    const parent = engine.createBlock({ parentId: a.id, type: 'toggle' })
    const child = engine.createBlock({ parentId: parent.id, type: 'text' })
    const edit = (title: string) => engine.commit({
      label: title, operations: [{ table: 'block', id: child.id, path: ['properties'], command: 'update', args: { title: [[title]] } }]
    }).id
    const before = edit('before move')
    engine.moveBlock({ blockId: parent.id, targetParentId: b.id, targetParentTable: 'block' })
    const after = edit('after move')
    engine.permanentlyDeleteBlock(parent.id)
    const verify = () => {
      const history = (page: BlockRecord) => engine.getPageHistory(page.id).map(tx => tx.id)
      expect(history(a)).toContain(before)
      expect(history(a)).not.toContain(after)
      expect(history(b)).toContain(after)
      expect(history(b)).not.toContain(before)
      expect(engine.getPageHistory(b.id, 1)[0].label).toBe('Delete permanently')
      expect(engine.getPageHistory('missing')).toEqual([])
    }
    verify()
    engine.db.exec('DROP TABLE transaction_pages')
    const workspaceDir = engine.workspaceDir
    engine.close()
    engine = new TopiaEngine({ workspaceDir })
    verify()
  })

  it('removes newly written asset bytes if the import fails during its final commit', () => {
    const source = join(dir, 'attachments')
    mkdirSync(source)
    writeFileSync(join(source, 'Asset.md'), '# Asset\n\n[file](note.txt)')
    writeFileSync(join(source, 'note.txt'), 'transactional asset')
    engine.db.exec(`CREATE TEMP TRIGGER fail_import BEFORE INSERT ON transactions
      WHEN NEW.author = 'import' BEGIN SELECT RAISE(ABORT, 'failed log'); END`)
    expect(() => importWorkspaceDirectory(engine, source)).toThrow(/failed log/)
    expect(engine.assets.listAssets()).toEqual([])
    expect(readdirSync(engine.assets.assetsDir, { recursive: true, withFileTypes: true })
      .some(entry => entry.isFile())).toBe(false)
    engine.db.exec('DROP TRIGGER fail_import')
    expect(importWorkspaceDirectory(engine, source).assetsImported).toBe(1)
  })

  it('publishes only complete backups when an attachment is missing', () => {
    const asset = engine.putAsset({ data: Buffer.from('missing'), filename: 'missing.txt', mimeType: 'text/plain' })
    rmSync(engine.resolveAssetFilePath(asset.id)!.filePath)
    const root = join(dir, 'backups')
    expect(() => createWorkspaceBackup(engine, root)).toThrow(/missing/i)
    expect(existsSync(root)).toBe(true)
    expect(readdirSync(root)).toEqual([])
  })
})
