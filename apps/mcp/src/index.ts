#!/usr/bin/env node
import { homedir } from 'node:os'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { getDefaultWorkspaceDir, getWorkspaceDirOverride, TopiaEngine } from '@topia/core'
import { handleMcpToolCall, availableMcpTools, WRITE_TOOLS } from './tools.js'

const workspaceDir =
  getWorkspaceDirOverride() ?? getDefaultWorkspaceDir(homedir())
const readOnlySetting = process.env.TOPIA_MCP_READONLY ?? process.env.LOCALNOTION_MCP_READONLY
const readOnly = readOnlySetting === '1' || readOnlySetting === 'true'

const engine = new TopiaEngine({ workspaceDir })

const server = new Server(
  {
    name: 'topia-mcp',
    version: '0.2.0'
  },
  {
    capabilities: {
      tools: {}
    }
  }
)

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: availableMcpTools(readOnly).map(tool => ({
    ...tool, annotations: { readOnlyHint: !WRITE_TOOLS.has(tool.name) }
  }))
}))

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: rawArgs } = request.params
  try {
    const data = handleMcpToolCall(
      engine,
      name,
      (rawArgs ?? {}) as Record<string, unknown>,
      readOnly
    )
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(data, null, 2)
        }
      ]
    }
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: error instanceof Error ? error.message : String(error)
        }
      ]
    }
  }
})

async function main(): Promise<void> {
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

process.on('SIGINT', () => {
  engine.close()
  process.exit(0)
})

process.on('SIGTERM', () => {
  engine.close()
  process.exit(0)
})

void main()
