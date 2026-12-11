import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv'
import { blockText, editBlocks, editBlocksDefinition } from './block-tools.js'
import { getDatabase, getDatabaseDefinition, queryDatabase, queryDatabaseDefinition, updateDatabaseRow } from './database-tools.js'
import { appendMarkdownBlocks } from './markdown-content.js'
import {
  exportPageToMarkdown,
  headingLevel,
  richTextToPlainText,
  type BlockRecord,
  type BlockType,
  type TopiaEngine,
  type PropertySchema,
  type PropertyType
} from '@topia/core'

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_workspace_info',
    description: 'Identify the local workspace bound to this server, its spaces, tool permissions and available tools.',
    inputSchema: { type: 'object', properties: {} }
  },
  editBlocksDefinition,
  {
    name: 'get_page_history',
    description: 'List recent transactions affecting a page, newest first. Request operation details when needed.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', minLength: 1 },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        includeOperations: { type: 'boolean', default: false }
      },
      required: ['pageId']
    }
  },
  {
    name: 'list_comments',
    description: 'Read comments and replies attached directly to a page or block, optionally filtered by resolution state.',
    inputSchema: {
      type: 'object',
      properties: { blockId: { type: 'string', minLength: 1 }, resolved: { type: 'boolean' } },
      required: ['blockId']
    }
  },
  {
    name: 'resolve_comment',
    description: 'Resolve a comment by ID or pass resolved=false to reopen it.',
    inputSchema: {
      type: 'object',
      properties: { commentId: { type: 'string', minLength: 1 }, resolved: { type: 'boolean', default: true } },
      required: ['commentId']
    }
  },
  {
    name: 'list_trash',
    description: 'List trashed pages and databases with their original paths, as in the desktop Trash.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'search_workspace',
    description: 'Search Topia pages and block contents (supports English FTS5 and Chinese substring search).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (empty returns recently edited pages)' },
        limit: { type: 'number', description: 'Max results (default 20)' }
      },
      required: ['query']
    }
  },
  {
    name: 'get_page_tree',
    description: 'Return the hierarchical tree of all pages in the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        spaceId: { type: 'string', description: 'Optional space ID' }
      }
    }
  },
  {
    name: 'read_page',
    description: 'Read a page and its block subtree as clean Markdown (default) or full Block JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', description: 'UUID of the page to read' },
        format: { type: 'string', enum: ['markdown', 'json'], description: 'Output format (default markdown)' }
      },
      required: ['pageId']
    }
  },
  {
    name: 'create_page',
    description: 'Create a new page in Topia with optional Markdown body content.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Page title' },
        parentId: { type: 'string', description: 'Parent page UUID (omit to create under root Private space)' },
        icon: { type: 'string', description: 'Optional emoji icon' },
        markdown: { type: 'string', description: 'Optional Markdown content to convert into blocks' }
      },
      required: ['title']
    }
  },
  {
    name: 'append_markdown',
    description: 'Parse Markdown text and append structured blocks to an existing page.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', description: 'Target page UUID' },
        markdown: { type: 'string', description: 'Markdown content to append' }
      },
      required: ['pageId', 'markdown']
    }
  },
  {
    name: 'update_block',
    description: 'Update an existing block text, type, or to-do checked state.',
    inputSchema: {
      type: 'object',
      properties: {
        blockId: { type: 'string', description: 'Target block UUID' },
        title: { type: 'string', description: 'New text content. Paragraphs support inline Markdown such as **bold**.' },
        type: { type: 'string', description: 'Optional new block type' },
        checked: { type: 'boolean', description: 'For to_do blocks: checked state' }
      },
      required: ['blockId']
    }
  },
  {
    name: 'trash_blocks',
    description: 'Move one or more blocks/pages to Trash in a single atomic undoable transaction.',
    inputSchema: {
      type: 'object',
      properties: {
        blockIds: { type: 'array', items: { type: 'string' }, description: 'Block UUIDs to trash' }
      },
      required: ['blockIds']
    }
  },
  {
    name: 'list_databases',
    description: 'List all databases (collections) and their property schemas in Topia.',
    inputSchema: { type: 'object', properties: {} }
  },
  getDatabaseDefinition,
  queryDatabaseDefinition,
  {
    name: 'create_database_row',
    description: 'Create a new row (page) inside a Topia database.',
    inputSchema: {
      type: 'object',
      properties: {
        collectionId: { type: 'string', description: 'Database collection UUID' },
        title: { type: 'string', description: 'Row title (Name)' },
        properties: { type: 'object', description: 'Map of property IDs to values' }
      },
      required: ['collectionId', 'title']
    }
  },
  {
    name: 'update_database_row',
    description: 'Update one or more property values on a database row (supports bidirectional Relations).',
    inputSchema: {
      type: 'object',
      properties: {
        rowId: { type: 'string', description: 'Row block UUID' },
        properties: { type: 'object', description: 'Map of property IDs to new values' }
      },
      required: ['rowId', 'properties']
    }
  },
  {
    name: 'update_workspace_style',
    description:
      'Update global workspace page typography & layout across ALL pages: font (default/serif/mono), smallText, fullWidth, and showOutline.',
    inputSchema: {
      type: 'object',
      properties: {
        font: { type: 'string', enum: ['default', 'serif', 'mono'], description: 'Global page font family' },
        smallText: { type: 'boolean', description: 'Use compact small text across all pages' },
        fullWidth: { type: 'boolean', description: 'Expand page reading/editing width across all pages' },
        showOutline: { type: 'boolean', description: 'Show floating page heading outline across all pages' }
      }
    }
  },
  {
    name: 'replace_page_content',
    description:
      'Replace all body blocks of an existing page with structured blocks parsed from Markdown (child subpages and embedded databases are preserved; undoable via Page History).',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', description: 'Target page UUID' },
        markdown: { type: 'string', description: 'Full replacement Markdown content for the page body' }
      },
      required: ['pageId', 'markdown']
    }
  },
  {
    name: 'move_page',
    description: 'Move a page or block under another parent page (or omit targetParentId to move to workspace root).',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', description: 'UUID of the page or block to move' },
        targetParentId: {
          type: 'string',
          description: 'Destination parent page UUID (omit to move to root Private space)'
        }
      },
      required: ['pageId']
    }
  },
  {
    name: 'restore_from_trash',
    description:
      'Restore trashed pages/blocks by UUID, or call with empty blockIds to list currently trashed pages.',
    inputSchema: {
      type: 'object',
      properties: {
        blockIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'UUIDs to restore (omit or pass empty array to list trashed pages)'
        }
      }
    }
  },
  {
    name: 'create_database',
    description: 'Create a new multi-view database with custom typed properties and optional initial rows.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Database name' },
        parentId: { type: 'string', description: 'Optional parent page UUID (omit to create at workspace root)' },
        inline: { type: 'boolean', description: 'If parentId is provided, embed inline inside the page (default true)' },
        properties: {
          type: 'array',
          description: 'Additional columns besides the primary Name (title) column',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Optional property key ID' },
              name: { type: 'string', description: 'Column display name' },
              type: {
                type: 'string',
                enum: ['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'email', 'status'],
                description: 'Column type'
              },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'For select/multi_select/status: preset option labels'
              }
            },
            required: ['name', 'type']
          }
        },
        rows: {
          type: 'array',
          description: 'Optional initial rows to populate',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Row primary Name' },
              properties: { type: 'object', description: 'Map of property IDs or names to values' }
            },
            required: ['title']
          }
        }
      },
      required: ['name']
    }
  },
  {
    name: 'add_comment',
    description: 'Leave a review comment on a page or specific block without modifying the document text.',
    inputSchema: {
      type: 'object',
      properties: {
        blockId: { type: 'string', description: 'Target page or block UUID' },
        text: { type: 'string', description: 'Comment body text' },
        parentCommentId: { type: 'string', minLength: 1, description: 'Reply to a comment on the same block' }
      },
      required: ['blockId', 'text']
    }
  },
  {
    name: 'write_css_snippet',
    description:
      'Create or update a custom CSS snippet file in the workspace snippets/ folder and enable it for live styling.',
    inputSchema: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: 'Snippet filename (e.g. serif-cards.css)' },
        css: { type: 'string', description: 'Valid CSS rules to apply to the workspace' },
        enabled: { type: 'boolean', description: 'Enable immediately (default true)' }
      },
      required: ['filename', 'css']
    }
  },
  {
    name: 'list_backlinks',
    description: 'List all pages that mention/link to a target page.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string', description: 'Target page UUID' }
      },
      required: ['pageId']
    }
  }
]

export const WRITE_TOOLS = new Set([
  'edit_blocks',
  'resolve_comment',
  'create_page',
  'append_markdown',
  'replace_page_content',
  'update_block',
  'update_workspace_style',
  'move_page',
  'trash_blocks',
  'restore_from_trash',
  'create_database',
  'create_database_row',
  'update_database_row',
  'add_comment',
  'write_css_snippet'
])

function touchSyncTrigger(workspaceDir: string): void {
  try {
    writeFileSync(join(workspaceDir, '.sync-trigger'), String(Date.now()), 'utf8')
  } catch {
    // Best-effort notification to running desktop app
  }
}

function renderSubtreeAsMarkdown(
  rootId: string,
  blocks: Record<string, BlockRecord>,
  depth = 0,
  visiting: Set<string> = new Set()
): string {
  if (visiting.has(rootId)) return ''
  const block = blocks[rootId]
  if (!block || !block.alive) return ''
  visiting.add(rootId)

  const lines: string[] = []
  const indent = '  '.repeat(Math.max(0, depth - 1))
  const text = richTextToPlainText(block.properties.title)

  if (depth === 0) {
    lines.push(`# ${block.format.page_icon ? `${block.format.page_icon} ` : ''}${text || 'Untitled'}`)
    lines.push('')
  } else {
    switch (block.type) {
      case 'header': case 'sub_header': case 'sub_sub_header': case 'heading_4':
      case 'toggle_header_1': case 'toggle_header_2': case 'toggle_header_3': case 'toggle_header_4':
        lines.push('#'.repeat(headingLevel(block.type)!) + ' ' + text)
        break
      case 'bulleted_list':
      case 'toggle':
        lines.push(`${indent}- ${text}`)
        break
      case 'numbered_list':
        lines.push(`${indent}1. ${text}`)
        break
      case 'to_do': {
        const checked = richTextToPlainText(block.properties.checked) === 'Yes'
        lines.push(`${indent}- [${checked ? 'x' : ' '}] ${text}`)
        break
      }
      case 'quote':
        lines.push(`> ${text}`)
        break
      case 'callout':
        lines.push(`> ${block.format.page_icon || '💡'} ${text}`)
        break
      case 'code': {
        const lang = richTextToPlainText(block.properties.language) || ''
        lines.push(`\`\`\`${lang}\n${text}\n\`\`\``)
        break
      }
      case 'equation':
        lines.push(`$$\n${text}\n$$`)
        break
      case 'divider':
        lines.push('---')
        break
      case 'page':
      case 'collection_view_page':
        lines.push(`${indent}- 📄 [[${text || 'Untitled'}]] (id: ${block.id})`)
        break
      case 'collection_view':
        lines.push(`${indent}[Database View: ${text || 'Database'} (collection_id: ${block.format.collection_id ?? ''})]`)
        break
      default:
        if (text) lines.push(`${indent}${text}`)
        break
    }
  }

  if (depth === 0 || (block.type !== 'page' && block.type !== 'collection_view_page')) {
    const childIds =
      block.type === 'synced_reference' && block.format.synced_source_id
        ? blocks[block.format.synced_source_id]?.content ?? []
        : block.content
    for (const cid of childIds) {
      const childMd = renderSubtreeAsMarkdown(cid, blocks, depth + 1, visiting)
      if (childMd) lines.push(childMd)
    }
  }

  visiting.delete(rootId)
  return lines.join('\n')
}

export function availableMcpTools(readOnly: boolean) {
  return readOnly ? MCP_TOOLS.filter(tool => !WRITE_TOOLS.has(tool.name)) : MCP_TOOLS
}

const validator = new AjvJsonSchemaValidator()
const validateArguments = new Map(MCP_TOOLS.map(tool => [
  tool.name, validator.getValidator(tool.inputSchema)
]))

const groupedWrites = new Set([
  'create_page', 'append_markdown', 'replace_page_content', 'update_block',
  'create_database', 'restore_from_trash', 'add_comment'
])

export function handleMcpToolCall(
  engine: TopiaEngine,
  toolName: string,
  args: Record<string, unknown>,
  readOnly = false
): unknown {
  const validate = validateArguments.get(toolName)
  if (!validate) throw new Error(`Unknown MCP tool: ${toolName}`)
  const validation = validate(args)
  if (!validation.valid) throw new Error(`Invalid ${toolName} arguments: ${validation.errorMessage}`)

  const listingTrash = toolName === 'restore_from_trash' &&
    (args.blockIds === undefined || (Array.isArray(args.blockIds) && args.blockIds.length === 0))
  const writes = WRITE_TOOLS.has(toolName) && !listingTrash
  if (readOnly && writes) {
    throw new Error(`Topia MCP server is running in read-only mode; "${toolName}" is disabled.`)
  }
  const execute = () => dispatchToolCall(engine, toolName, args, readOnly)
  const result = writes && groupedWrites.has(toolName)
    ? engine.tx.runCommand('mcp', toolName, execute)
    : execute()
  if (writes) touchSyncTrigger(engine.workspaceDir)
  return result
}

function dispatchToolCall(
  engine: TopiaEngine, toolName: string, args: Record<string, unknown>, readOnly: boolean
): unknown {
  let result: unknown

  switch (toolName) {
    case 'get_workspace_info': {
      const spaces = engine.getSpaces().map(({ id, name, icon }) => ({ id, name, icon }))
      return {
        workspaceDir: engine.workspaceDir, primarySpaceId: spaces[0]?.id ?? null,
        name: spaces[0]?.name ?? null, spaces, readOnly,
        tools: availableMcpTools(readOnly).map(tool => tool.name)
      }
    }
    case 'get_page_history': {
      const pageId = String(args.pageId)
      const page = engine.getBlock(pageId)
      if (!page || (page.type !== 'page' && page.type !== 'collection_view_page')) throw new Error(`Page not found: ${pageId}`)
      const transactions = engine.getPageHistory(pageId, Number(args.limit ?? 20))
      return { pageId, transactions: transactions.map(({ id, author, label, timestamp, operations }) => ({
        id, author, label, timestamp, operationCount: operations.length,
        ...(args.includeOperations ? { operations } : {})
      })) }
    }
    case 'list_comments': {
      const blockId = String(args.blockId)
      if (!engine.getBlock(blockId)?.alive) throw new Error(`Block not found: ${blockId}`)
      const comments = engine.listComments(blockId)
      return { blockId, comments: comments.filter(c => args.resolved === undefined || c.resolved === args.resolved) }
    }
    case 'resolve_comment':
      return engine.resolveComment(String(args.commentId), args.resolved !== false, 'mcp')
    case 'list_trash':
      return { trashedPages: engine.getTrashedPages() }
    case 'edit_blocks':
      return editBlocks(engine, args)
    case 'get_database':
      return getDatabase(engine, args)
    case 'search_workspace': {
      const query = String(args.query ?? '')
      const limit = typeof args.limit === 'number' ? args.limit : 20
      result = engine.search(query, limit)
      break
    }

    case 'get_page_tree': {
      const spaceId = typeof args.spaceId === 'string' ? args.spaceId : undefined
      result = {
        spaces: engine.getSpaces(),
        tree: engine.getPageTree(spaceId)
      }
      break
    }

    case 'read_page': {
      const pageId = String(args.pageId ?? '')
      const format = args.format === 'json' ? 'json' : 'markdown'
      const root = engine.getBlock(pageId)
      if (!root) throw new Error(`Page not found: ${pageId}`)
      if (format === 'json') {
        result = engine.getBlockSubtree(pageId)
      } else {
        const wsStyle = engine.getKvState<Record<string, unknown>>('workspace_style_v1')
        let markdown: string
        if (root.alive && (root.type === 'page' || root.type === 'collection_view_page')) {
          markdown = exportPageToMarkdown(engine, pageId)
          if (root.format.page_icon) markdown = markdown.replace(/^# /, () => '# ' + root.format.page_icon + ' ')
        } else {
          const subtree = engine.getBlockSubtree(pageId)!
          markdown = renderSubtreeAsMarkdown(pageId, subtree.blocks)
        }
        result = {
          pageId,
          title: richTextToPlainText(root.properties.title) || 'Untitled',
          icon: root.format.page_icon ?? '',
          workspaceStyle: {
            font: wsStyle?.font === 'serif' || wsStyle?.font === 'mono' ? wsStyle.font : 'default',
            smallText: Boolean(wsStyle?.smallText),
            fullWidth: Boolean(wsStyle?.fullWidth),
            showOutline: wsStyle?.showOutline !== false
          },
          markdown
        }
      }
      break
    }

    case 'create_page': {
      const title = String(args.title ?? 'Untitled')
      const parentId = typeof args.parentId === 'string' && args.parentId ? args.parentId : undefined
      const icon = typeof args.icon === 'string' ? args.icon : undefined
      const space = engine.getSpaces()[0]
      if (!parentId && !space) throw new Error('No default workspace space available')

      const page = engine.createPage({
        parentId: parentId ?? space.id,
        parentTable: parentId ? 'block' : 'space',
        title,
        icon,
        author: 'mcp'
      })

      let appendedCount = 0
      if (typeof args.markdown === 'string' && args.markdown.trim()) {
        appendedCount = appendMarkdownBlocks(engine, page.id, args.markdown).length
      }
      result = { pageId: page.id, title, appendedBlocks: appendedCount }
      break
    }

    case 'append_markdown': {
      const pageId = String(args.pageId ?? '')
      const markdown = String(args.markdown ?? '')
      const page = engine.getBlock(pageId)
      if (!page || !page.alive) throw new Error(`Target page not found: ${pageId}`)
      const created = appendMarkdownBlocks(engine, pageId, markdown)
      result = { pageId, appendedBlockIds: created.map((b) => b.id) }
      break
    }

    case 'update_block': {
      const blockId = String(args.blockId ?? '')
      if (typeof args.type === 'string') {
        engine.turnBlockInto(blockId, args.type as BlockType, 'mcp')
      }
      const patch: Record<string, unknown> = {}
      if (typeof args.title === 'string') {
        const block = engine.getBlock(blockId)
        if (!block?.alive) throw new Error(`Block not found: ${blockId}`)
        patch.title = blockText(block.type, args.title, block.properties.title)
      }
      if (typeof args.checked === 'boolean') {
        patch.checked = [[args.checked ? 'Yes' : 'No']]
      }
      const updated =
        Object.keys(patch).length > 0
          ? engine.updateBlockProperties(blockId, patch, 'mcp')
          : engine.getBlock(blockId)
      result = updated
      break
    }

    case 'update_workspace_style': {
      const kvKey = 'workspace_style_v1'
      const current = engine.getKvState<Record<string, unknown>>(kvKey) ?? {}
      const next = {
        font:
          args.font === 'default' || args.font === 'serif' || args.font === 'mono'
            ? args.font
            : current.font === 'serif' || current.font === 'mono'
              ? current.font
              : 'default',
        smallText: typeof args.smallText === 'boolean' ? args.smallText : Boolean(current.smallText),
        fullWidth: typeof args.fullWidth === 'boolean' ? args.fullWidth : Boolean(current.fullWidth),
        showOutline: typeof args.showOutline === 'boolean' ? args.showOutline : current.showOutline !== false
      }
      engine.setKvState(kvKey, next)
      result = next
      break
    }

    case 'trash_blocks': {
      const ids = Array.isArray(args.blockIds) ? args.blockIds.map(String) : []
      engine.batchTrashBlocks(ids, 'mcp')
      result = { trashedCount: ids.length }
      break
    }

    case 'list_databases': {
      result = engine.listCollections().map((c) => ({
        id: c.id,
        name: c.name,
        icon: c.icon,
        properties: Object.values(c.schema).map((p) => ({
          id: p.id,
          name: p.name,
          type: p.type
        }))
      }))
      break
    }

    case 'query_database':
      return queryDatabase(engine, args)

    case 'create_database_row': {
      const collectionId = String(args.collectionId ?? '')
      const title = String(args.title ?? '')
      const properties =
        args.properties && typeof args.properties === 'object'
          ? (args.properties as Record<string, unknown>)
          : {}
      const row = engine.createDatabaseRow(collectionId, properties, title, 'mcp')
      result = { rowId: row.id, title }
      break
    }

    case 'update_database_row':
      return updateDatabaseRow(engine, args)

    case 'replace_page_content': {
      const pageId = String(args.pageId ?? '')
      const markdown = String(args.markdown ?? '')
      const subtree = engine.getBlockSubtree(pageId)
      if (!subtree?.root.alive) throw new Error(`Target page not found: ${pageId}`)
      const removableIds = subtree.root.content.filter((cid) => {
        const child = subtree.blocks[cid]
        return (
          child &&
          child.alive &&
          child.type !== 'page' &&
          child.type !== 'collection_view_page' &&
          child.type !== 'collection_view'
        )
      })
      // A nested page under a toggle/list would otherwise be trashed with its container.
      const pending = [...removableIds]
      while (pending.length) {
        const block = subtree.blocks[pending.pop()!]
        if (!block?.alive) continue
        if (['page', 'collection_view_page', 'collection_view'].includes(block.type)) {
          throw new Error('Body contains a nested page or database. Use edit_blocks for a targeted change.')
        }
        pending.push(...block.content)
      }
      if (removableIds.length > 0) {
        engine.batchTrashBlocks(removableIds, 'mcp')
      }
      const created = appendMarkdownBlocks(engine, pageId, markdown)
      result = {
        pageId,
        replacedCount: removableIds.length,
        createdCount: created.length
      }
      break
    }

    case 'move_page': {
      const pageId = String(args.pageId ?? '')
      const targetParentId = typeof args.targetParentId === 'string' && args.targetParentId ? args.targetParentId : undefined
      const space = engine.getSpaces()[0]
      if (!targetParentId && !space) throw new Error('No default workspace space available')
      engine.moveBlock({
        blockId: pageId,
        targetParentId: targetParentId ?? space.id,
        targetParentTable: targetParentId ? 'block' : 'space',
        author: 'mcp'
      })
      result = { pageId, targetParentId: targetParentId ?? space.id }
      break
    }

    case 'restore_from_trash': {
      const ids = Array.isArray(args.blockIds) ? args.blockIds.map(String).filter(Boolean) : []
      if (ids.length === 0) {
        result = { trashedPages: engine.getTrashedPages() }
      } else {
        const restored: string[] = []
        for (const id of ids) {
          engine.restoreBlock(id, 'mcp')
          restored.push(id)
        }
        result = { restoredIds: restored }
      }
      break
    }

    case 'create_database': {
      const name = String(args.name ?? 'Untitled Database').trim() || 'Untitled Database'
      const parentId = typeof args.parentId === 'string' && args.parentId ? args.parentId : undefined
      const inline = parentId ? args.inline !== false : false
      const space = engine.getSpaces()[0]
      if (!parentId && !space) throw new Error('No default workspace space available')

      const schema: Record<string, PropertySchema> = {
        title: { id: 'title', name: 'Name', type: 'title' }
      }
      const nameToId = new Map<string, string>([['name', 'title'], ['title', 'title']])
      const palette = ['blue', 'green', 'orange', 'purple', 'pink', 'gray', 'yellow']
      const rawProps = Array.isArray(args.properties) ? args.properties : []
      for (let idx = 0; idx < rawProps.length; idx++) {
        const p = rawProps[idx] as { id?: string; name?: string; type?: string; options?: string[] }
        if (!p || typeof p.name !== 'string' || !p.name.trim()) continue
        const cleanName = p.name.trim()
        const rawId =
          typeof p.id === 'string' && p.id.trim()
            ? p.id.trim()
            : cleanName
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_|_$/g, '') || `prop_${idx + 1}`
        const propId = schema[rawId] ? `${rawId}_${idx + 1}` : rawId
        const propType = (typeof p.type === 'string' ? p.type : 'text') as PropertyType
        const options =
          Array.isArray(p.options) && p.options.length > 0
            ? p.options.map((opt, oi) => ({
                id: `opt_${idx}_${oi}`,
                value: String(opt),
                color: palette[oi % palette.length]
              }))
            : undefined
        schema[propId] = {
          id: propId,
          name: cleanName,
          type: propType,
          ...(options ? { options } : {})
        }
        nameToId.set(cleanName.toLowerCase(), propId)
        nameToId.set(propId.toLowerCase(), propId)
      }

      const createdDb = engine.createDatabase({
        parentId: parentId ?? space.id,
        parentTable: parentId ? 'block' : 'space',
        name,
        inline,
        schema,
        author: 'mcp'
      })

      const createdRowIds: string[] = []
      const rawRows = Array.isArray(args.rows) ? args.rows : []
      for (const r of rawRows) {
        const rowObj = r as { title?: string; properties?: Record<string, unknown> }
        if (!rowObj || typeof rowObj.title !== 'string') continue
        const mappedProps: Record<string, unknown> = {}
        if (rowObj.properties && typeof rowObj.properties === 'object') {
          for (const [k, v] of Object.entries(rowObj.properties)) {
            const resolvedKey = nameToId.get(k.toLowerCase()) ?? k
            if (resolvedKey !== 'title') mappedProps[resolvedKey] = v
          }
        }
        const row = engine.createDatabaseRow(createdDb.collection.id, mappedProps, rowObj.title, 'mcp')
        createdRowIds.push(row.id)
      }

      result = {
        collectionId: createdDb.collection.id,
        blockId: createdDb.block.id,
        name,
        propertyIds: Object.keys(schema),
        createdRows: createdRowIds.length
      }
      break
    }

    case 'add_comment': {
      const blockId = String(args.blockId ?? '')
      const text = String(args.text ?? '').trim()
      if (!blockId || !text) throw new Error('blockId and text are required')
      if (!engine.getBlock(blockId)?.alive) throw new Error(`Block not found: ${blockId}`)
      const parentId = args.parentCommentId as string | undefined
      if (parentId && !engine.listComments(blockId).some(c => c.id === parentId)) {
        throw new Error('Parent comment must belong to the same block')
      }
      const comment = engine.addComment(blockId, text, parentId, 'mcp')
      result = { commentId: comment.id, blockId, text: comment.text }
      break
    }

    case 'write_css_snippet': {
      const rawName = String(args.filename ?? 'custom.css').trim()
      const css = String(args.css ?? '')
      const enabled = args.enabled !== false
      const base = rawName.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, '') || 'custom'
      const filename = base.endsWith('.css') ? base : `${base}.css`
      const snippetsDir = join(engine.workspaceDir, 'snippets')
      mkdirSync(snippetsDir, { recursive: true })
      writeFileSync(join(snippetsDir, filename), css, 'utf8')
      const kvKey = 'enabled_css_snippets_v1'
      const currentRaw = engine.getKvState<string[]>(kvKey)
      const set = new Set(Array.isArray(currentRaw) ? currentRaw : [])
      if (enabled) set.add(filename)
      else set.delete(filename)
      engine.setKvState(kvKey, [...set])
      result = { filename, enabled, bytes: Buffer.byteLength(css, 'utf8') }
      break
    }

    case 'list_backlinks': {
      const pageId = String(args.pageId ?? '')
      result = engine.getBacklinks(pageId)
      break
    }

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`)
  }

  return result
}
