import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine } from '@topia/core'
import { availableMcpTools, handleMcpToolCall } from './tools.js'

describe('Topia MCP Server tools', () => {
  let tmpDir: string
  let engine: TopiaEngine

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'topia-mcp-test-'))
    engine = new TopiaEngine({ workspaceDir: tmpDir })
  })

  afterEach(() => {
    engine.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('creates pages from markdown, queries databases, enforces read-only, and touches sync trigger', () => {
    const created = handleMcpToolCall(engine, 'create_page', {
      title: 'Agent Spec',
      icon: '🤖',
      markdown: '## Goals\n#### Milestones\n- [x] Ship MCP\n- [ ] Connect Codex'
    }) as { pageId: string; appendedBlocks: number }

    expect(created.appendedBlocks).toBe(4)
    expect(existsSync(join(tmpDir, '.sync-trigger'))).toBe(true)

    const read = handleMcpToolCall(engine, 'read_page', {
      pageId: created.pageId,
      format: 'markdown'
    }) as { markdown: string }

    expect(read.markdown).toContain('# 🤖 Agent Spec')
    expect(read.markdown).toContain('#### Milestones')
    expect(read.markdown).toContain('- [x] Ship MCP')

    // Read-only guard rejects writes
    expect(() =>
      handleMcpToolCall(engine, 'create_page', { title: 'Blocked' }, true)
    ).toThrow(/read-only mode/)

    // Database query & row creation via MCP
    const { collection } = engine.createDatabase({
      parentId: created.pageId,
      parentTable: 'block',
      name: 'Agent Tasks',
      inline: true,
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: {
          id: 'status', name: 'Status', type: 'status',
          options: [{ id: 'done', value: 'Done', color: 'green' }]
        },
        progress: { id: 'progress', name: 'Progress', type: 'number' }
      }
    })
    handleMcpToolCall(engine, 'create_database_row', {
      collectionId: collection.id,
      title: 'Verify live sync',
      properties: { status: 'Done', progress: 100 }
    })

    const queried = handleMcpToolCall(engine, 'query_database', {
      collectionId: collection.id,
      search: 'live sync'
    }) as { total: number; rows: Array<{ properties: Record<string, unknown> }> }

    expect(queried.total).toBe(1)
    expect(queried.rows[0].properties).toMatchObject({ status: 'Done', progress: 100 })
  })

  it('discovers the bound workspace and supports the legacy read-only trash listing', () => {
    const space = engine.getSpaces()[0]
    engine.trashBlock(space.pages[0])
    const info = handleMcpToolCall(engine, 'get_workspace_info', {}, true)
    expect(info).toMatchObject({ primarySpaceId: space.id, workspaceDir: tmpDir, readOnly: true })
    const names = availableMcpTools(true).map(tool => tool.name)
    expect(info).toMatchObject({ tools: names })
    expect(names).toContain('list_trash')
    expect(names).not.toContain('resolve_comment')
    const trash = handleMcpToolCall(engine, 'list_trash', {}, true)
    expect(trash).toMatchObject({ trashedPages: expect.arrayContaining([expect.objectContaining({ id: space.pages[0] })]) })
    expect(handleMcpToolCall(engine, 'restore_from_trash', { blockIds: [] }, true)).toEqual(trash)
    expect(() => handleMcpToolCall(engine, 'restore_from_trash', { blockIds: [space.pages[0]] }, true)).toThrow(/read-only/)
    expect(existsSync(join(tmpDir, '.sync-trigger'))).toBe(false)
  })

  it('reads, replies to, resolves and reopens block comments', () => {
    const [blockId] = engine.getSpaces()[0].pages
    const call = (name: string, args: Record<string, unknown>) => handleMcpToolCall(engine, name, args)
    const { commentId } = call('add_comment', { blockId, text: 'Question' }) as { commentId: string }
    call('add_comment', { blockId, text: 'Answer', parentCommentId: commentId })
    expect(call('list_comments', { blockId })).toMatchObject({ comments: [
      expect.objectContaining({ id: commentId }), expect.objectContaining({ parent_comment_id: commentId })
    ] })
    expect(call('resolve_comment', { commentId })).toMatchObject({ resolved: true })
    expect(call('list_comments', { blockId, resolved: true })).toMatchObject({ comments: [{ id: commentId }] })
    expect(call('resolve_comment', { commentId, resolved: false })).toMatchObject({ resolved: false })
    const other = engine.createPage({ parentTable: 'block', parentId: blockId })
    expect(() => call('add_comment', { blockId: other.id, text: 'Invalid', parentCommentId: commentId })).toThrow(/same block/)
    expect(engine.listComments(other.id)).toEqual([])
  })

  it('groups body writes in page history, preserves Markdown marks, and rejects incomplete replacements', () => {
    const call = (name: string, args: Record<string, unknown>) => handleMcpToolCall(engine, name, args)
    const { pageId } = call('create_page', { title: 'Doc', markdown: '- **Original**\n  - Nested' }) as { pageId: string }
    expect(call('read_page', { pageId })).toMatchObject({ markdown: expect.stringContaining('**Original**') })
    expect(call('get_page_history', { pageId, limit: 1 })).toMatchObject({
      transactions: [{ author: 'mcp', label: 'create_page' }]
    })
    const before = engine.getBlock(pageId)!.content
    expect(() => call('replace_page_content', { pageId })).toThrow(/markdown/)
    expect(engine.getBlock(pageId)!.content).toEqual(before)
    call('replace_page_content', { pageId, markdown: 'Replacement' })
    expect(call('get_page_history', { pageId, includeOperations: true, limit: 1 })).toMatchObject({
      transactions: [{ author: 'mcp', label: 'replace_page_content', operations: expect.any(Array) }]
    })
    engine.undo()
    expect(engine.getBlock(pageId)!.content).toEqual(before)
    expect(engine.getBlock(before[0])?.alive).toBe(true)
    const child = engine.createPage({ parentTable: 'block', parentId: before[0] })
    expect(() => call('replace_page_content', { pageId, markdown: '' })).toThrow(/nested page/)
    expect(engine.getBlock(child.id)?.alive).toBe(true)
  })
})
