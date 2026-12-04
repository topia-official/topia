import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportPageToMarkdown, TopiaEngine, workspaceAssetUrl, workspaceLink } from '@topia/core'
import { appendMarkdownBlocks } from './markdown-content.js'

describe('appendMarkdownBlocks', () => {
  let dir: string
  let engine: TopiaEngine
  let pageId: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-markdown-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    pageId = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space', title: 'Notes' }).id
  })

  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('appends formatted blocks in document order and undoes the whole append', () => {
    const original = engine.createBlock({ parentId: pageId, type: 'text', title: 'Existing' })
    const before = engine.getRecentTransactions().length
    const created = appendMarkdownBlocks(engine, pageId, [
      '# Notes', '- **one**', '  1. _two_', '     - [x] [done](https://example.org)',
      '  ~~~ts', '    **literal**', '  ~~~', '> quoted', '---',
      '| A | B |', '| --- | --- |', '| ~~old~~ | `new` |'
    ].join('\r\n')).map(({ id }) => engine.getBlock(id)!)
    expect(created.map(b => b.type)).toEqual([
      'header', 'bulleted_list', 'numbered_list', 'to_do', 'code', 'quote', 'divider', 'table', 'table_row', 'table_row'
    ])
    const [heading, bullet, numbered, task, code, quote, divider, table, header, row] = created
    expect(engine.getBlock(pageId)!.content).toEqual([original.id, heading.id, bullet.id, quote.id, divider.id, table.id])
    expect(bullet.content).toEqual([numbered.id, code.id])
    expect(numbered.content).toEqual([task.id])
    expect(bullet.properties.title).toEqual([['one', [['b']]]])
    expect(numbered.properties.title).toEqual([['two', [['i']]]])
    expect(task.properties).toMatchObject({ checked: [['Yes']], title: [['done', [['a', 'https://example.org']]]] })
    expect(code.properties).toMatchObject({ language: [['ts']], title: [['  **literal**']] })
    expect(table.content).toEqual([header.id, row.id])
    expect(row.properties).toMatchObject({ col_1: [['old', [['s']]]], col_2: [['new', [['c']]]] })
    expect(engine.getRecentTransactions()).toHaveLength(before + 1)
    expect(engine.getRecentTransactions()[0].author).toBe('mcp')
    engine.tx.undo()
    expect(engine.getBlock(pageId)!.content).toEqual([original.id])
  })

  it('parses paragraphs, rich link labels and toggle children', () => {
    const created = appendMarkdownBlocks(engine, pageId, [
      '<details>', '<summary>**More**</summary>', '', 'First line',
      'Read [**guide**](https://example.org/guide)', '***', '</details>', 'After'
    ].join('\n')).map(({ id }) => engine.getBlock(id)!)
    const [toggle, paragraph, divider, after] = created
    expect(created.map(b => b.type)).toEqual(['toggle', 'text', 'divider', 'text'])
    expect(engine.getBlock(pageId)!.content).toEqual([toggle.id, after.id])
    expect(toggle.content).toEqual([paragraph.id, divider.id])
    expect(paragraph.properties.title).toEqual([
      ['First line\nRead '], ['guide', [['a', 'https://example.org/guide'], ['b']]]
    ])
  })

  it('keeps local file references literal and accepts a remote image', () => {
    const path = join(dir, 'private.png')
    writeFileSync(path, 'workspace-only content')
    const local = [path, pathToFileURL(path).href, '../private.png'].map(href => '![local](' + href + ')')
    const created = appendMarkdownBlocks(engine, pageId, [...local, '![remote](https://example.org/image.png)'].join('\n\n'))
    const blocks = created.map(({ id }) => engine.getBlock(id)!)
    expect(blocks.slice(0, 3).map(b => [b.type, b.properties.title])).toEqual(local.map(raw => ['text', [[raw]]]))
    expect(blocks[3]).toMatchObject({ type: 'image', format: { display_source: 'https://example.org/image.png' } })
  })

  it('appends references to a child in place and indexes their backlinks', () => {
    const child = engine.createPage({ parentId: pageId, parentTable: 'block', title: 'Child' })
    const sibling = engine.createPage({ parentId: pageId, parentTable: 'block', title: 'Sibling' })
    const url = workspaceLink({ pageId: child.id })
    const reference = '[Child](' + url + ') <!-- topia:link_to_page -->'
    const [mention, link] = appendMarkdownBlocks(engine, pageId, '[alias](' + url + ')\n\n' + reference)
    expect(engine.getBlock(pageId)!.content).toEqual([child.id, sibling.id, mention.id, link.id])
    expect(engine.getBlock(mention.id)).toMatchObject({ type: 'text', properties: { title: [['alias', [['p', child.id]]]] } })
    expect(engine.getBlock(link.id)).toMatchObject({ type: 'link_to_page', properties: { title: [['Child', [['p', child.id, 'Child']]]] } })
    expect(engine.getBacklinks(child.id)).toMatchObject([{ id: pageId, blockId: mention.id }])
    const other = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space', title: 'Other' })
    const [otherLink] = appendMarkdownBlocks(engine, other.id, reference.replace('](topia://', '](localnotion://'))
    expect(engine.getBacklinks(child.id)).toContainEqual(expect.objectContaining({ id: other.id, blockId: otherLink.id }))
    expect(exportPageToMarkdown(engine, pageId)).toContain(reference)
  })

  it('round-trips an anchored workspace URL with its block fragment', () => {
    const target = engine.createBlock({ parentId: pageId, type: 'text', title: 'Target' })
    const url = workspaceLink({ pageId, blockId: target.id })
    const line = 'See [section](' + url + ')'
    const [link] = appendMarkdownBlocks(engine, pageId, line.replace('topia://', 'localnotion://'))
    expect(engine.getBlock(link.id)!.properties.title).toEqual([['See '], ['section', [['a', url]]]])
    expect(engine.resolveWorkspaceLink(url)).toMatchObject({ pageId, blockId: target.id })
    expect(exportPageToMarkdown(engine, pageId)).toContain(line)
  })

  it('restores exported assets from metadata even when the stored file is offline', () => {
    const asset = engine.putAsset({ filename: 'manual.pdf', mimeType: 'application/octet-stream', data: Uint8Array.of(1, 2) })
    const url = workspaceAssetUrl(asset.id)
    engine.createBlock({ parentId: pageId, type: 'pdf', title: 'Manual', format: { display_source: url } })
    const exported = exportPageToMarkdown(engine, pageId)
    const line = '[Manual](' + url + ')'
    expect(exported).toContain(line)
    rmSync(join(engine.assets.assetsDir, asset.relative_path))
    const missing = '![missing](topia-asset://unknown)'
    const [copy, inline, unresolved] = appendMarkdownBlocks(engine, pageId, [
      line.replace('topia-asset://', 'localnotion-asset://'), 'See ' + line, missing
    ].join('\n\n'))
    expect(engine.getBlock(copy.id)).toMatchObject({ type: 'pdf', properties: { source: [[url]] }, format: { display_source: url } })
    expect(engine.getBlock(inline.id)!.properties.title).toEqual([['See '], ['Manual', [['a', url]]]])
    expect(engine.getBlock(unresolved.id)).toMatchObject({ type: 'text', properties: { title: [[missing]] } })
    expect(engine.assets.listAssets()).toEqual([asset])
  })

  it('rolls back a partial append and participates in an enclosing command', () => {
    const original = engine.getBlock(pageId)!.content
    const history = engine.getRecentTransactions()
    const create = engine.createBlock.bind(engine)
    const spy = vi.spyOn(engine, 'createBlock').mockImplementation(input => {
      if (input.type === 'numbered_list') throw new Error('insertion failed')
      return create(input)
    })
    expect(() => appendMarkdownBlocks(engine, pageId, '- parent\n  1. child')).toThrow('insertion failed')
    spy.mockRestore()
    expect(engine.getBlock(pageId)!.content).toEqual(original)
    expect(engine.getRecentTransactions()).toEqual(history)
    expect(() => engine.tx.runCommand('mcp', 'Replace page', () => {
      appendMarkdownBlocks(engine, pageId, '- parent\n  1. child')
      throw new Error('outer failure')
    })).toThrow('outer failure')
    expect(engine.getBlock(pageId)!.content).toEqual(original)
    expect(engine.getRecentTransactions()).toEqual(history)
    expect(appendMarkdownBlocks(engine, pageId, '  \r\n')).toEqual([])
  })
})
