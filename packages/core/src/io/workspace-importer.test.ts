import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TopiaEngine } from '../engine/workspace-service.js'
import { importWorkspaceDirectory } from './workspace-importer.js'

describe('Workspace directory importer', () => {
  let dir: string
  let source: string
  let engine: TopiaEngine
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-import-'))
    source = join(dir, 'source')
    mkdirSync(source)
    engine = new TopiaEngine({ workspaceDir: join(dir, 'work') })
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('uses the complete CSV once and resolves forward links to rows and the filtered CSV alias', () => {
    const db = 'Tasks ' + 'a'.repeat(32)
    const row = 'Sanitized filename ' + 'b'.repeat(32) + '.md'
    mkdirSync(join(source, db))
    writeFileSync(join(source, db + '.csv'), 'Name\nFix')
    writeFileSync(join(source, db + '_all.csv'), 'Name,Notes,Status,Tags\nFix,"a,\nb",Open,"A, B"\nShip,"say ""hello""",Closed,B')
    writeFileSync(join(source, db, row), '# Fix\n\nStatus: Open\n\n- top\n    - [x] nested')
    const target = encodeURIComponent(db)
    writeFileSync(join(source, 'A.md'), '# A\n\nSee [table](' + target + '.csv) and [item](' + target + '/' + encodeURIComponent(row) + ').')
    const report = importWorkspaceDirectory(engine, source)
    expect(report).toEqual({ pagesImported: 1, databasesImported: 1, rowsImported: 2, assetsImported: 0, warnings: [] })
    const collection = engine.listCollections().find(c => c.name === 'Tasks')!
    const bundle = engine.getDatabaseBundle(collection.id)!
    const fix = bundle.rows.find(r => r.properties.title?.[0][0] === 'Fix')!
    expect(fix.properties.col_2).toBe('a,\nb')
    expect(fix.properties.col_4).toEqual(['A', 'B'])
    expect(engine.getBlock(engine.getBlock(fix.content[0])!.content[0])!.properties.checked).toEqual([['Yes']])
    const a = engine.getPageTree().find(p => p.title === 'A')!
    const para = engine.getBlock(engine.getBlock(a.id)!.content[0])!
    expect(para.properties.title).toContainEqual(['table', [['p', collection.parent_id]]])
    expect(para.properties.title).toContainEqual(['item', [['p', fix.id]]])
  })

  it('imports repeated local attachments once and preserves unresolved links as text', () => {
    writeFileSync(join(dir, 'outside.txt'), 'private')
    writeFileSync(join(source, 'inside.txt'), 'ok')
    writeFileSync(join(source, 'Assets.md'), [
      'Inside **[document](inside.txt)** and \x60[example](missing.txt)\x60.', '', '[copy](inside.txt)', '', '[outside](%2e%2e/outside.txt)'
    ].join('\n'))
    const report = importWorkspaceDirectory(engine, source)
    expect(report.assetsImported).toBe(1)
    expect(report.warnings).toHaveLength(1)
    const page = engine.getPageTree().find(p => p.title === 'Assets')!
    const blocks = engine.getBlock(page.id)!.content.map(id => engine.getBlock(id)!)
    const url = blocks[1].format.display_source
    expect(url).toMatch(/^topia-asset:\/\//)
    expect(blocks[0].properties.title).toContainEqual(['document', [['b'], ['a', url]]])
    expect(blocks[2].properties.title).toContainEqual(['[outside](%2e%2e/outside.txt)'])
  })

  it.skipIf(process.platform === 'win32')('ignores source symlinks to files and directories', () => {
    writeFileSync(join(dir, 'outside.txt'), 'private')
    symlinkSync(join(dir, 'outside.txt'), join(source, 'alias.txt'))
    symlinkSync(dir, join(source, 'parent'))
    writeFileSync(join(source, 'Links.md'), '[file](alias.txt)\n\n[file](parent/outside.txt)')
    const report = importWorkspaceDirectory(engine, source)
    expect(report.assetsImported).toBe(0)
    expect(report.warnings).toHaveLength(2)
  })

  it('rolls back earlier pages and history when a later CSV is malformed', () => {
    writeFileSync(join(source, 'A.md'), '# A')
    writeFileSync(join(source, 'Z.csv'), 'Name\n"unfinished')
    const pages = engine.getPageTree()
    const history = engine.getRecentTransactions()
    const changed = vi.fn()
    const unsubscribe = engine.subscribe(changed)
    try {
      expect(() => importWorkspaceDirectory(engine, source)).toThrow(/Z.csv/)
      expect(engine.getPageTree()).toEqual(pages)
      expect(engine.getRecentTransactions()).toEqual(history)
      expect(changed).not.toHaveBeenCalled()
    } finally {
      unsubscribe()
    }
  })
})
