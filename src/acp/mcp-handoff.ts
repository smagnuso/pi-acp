import { RequestError } from '@agentclientprotocol/sdk'
import type { McpServer } from '@agentclientprotocol/sdk/unstable'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Env var carrying the client's MCP servers into the pi child. */
export const MCP_SERVERS_ENV = 'PI_ACP_MCP_SERVERS'

const MAX_HANDOFF_BYTES = 256 * 1024

export interface McpHandoff {
  servers: Array<{ name: string; config: Record<string, unknown> }>
  /** Shown to the user by the bridge extension. */
  warnings: string[]
}

// pi expands `$VAR` and runs `!command` in env and header values; ACP values are literal.
function literal(value: string): string {
  return value.replaceAll('$', () => '$$').replace(/^!/, () => '$!')
}

function literalRecord(entries: Array<{ name: string; value: string }>): Record<string, string> {
  return Object.fromEntries(entries.map(entry => [entry.name, literal(entry.value)]))
}

// pi allows only these characters, and treats `-` and `_` as the same.
function uniqueName(name: string, taken: Set<string>): string {
  const base = name.replace(/[^A-Za-z0-9_-]/g, '_') || 'server'
  let candidate = base
  for (let n = 2; taken.has(candidate.replaceAll('-', '_')); n++) candidate = `${base}_${n}`
  taken.add(candidate.replaceAll('-', '_'))
  return candidate
}

export function toPiMcpHandoff(servers: McpServer[]): McpHandoff {
  const handoff: McpHandoff = { servers: [], warnings: [] }
  const taken = new Set<string>()
  for (const server of servers) {
    if ('command' in server) {
      handoff.servers.push({
        name: uniqueName(server.name, taken),
        config: { command: server.command, args: server.args, env: literalRecord(server.env) }
      })
    } else if (server.type === 'http') {
      handoff.servers.push({
        name: uniqueName(server.name, taken),
        config: { type: 'http', url: server.url, headers: literalRecord(server.headers) }
      })
    } else {
      handoff.warnings.push(`MCP server "${server.name}" skipped: pi does not support the ${server.type} transport`)
    }
  }
  return handoff
}

/** Spawn additions mounting the servers, or {} when the client sent none. */
export function handoffSpawnArgs(servers: McpServer[]): {
  env?: Record<string, string>
  extraArgs?: string[]
} {
  if (servers.length === 0) return {}
  const raw = JSON.stringify(toPiMcpHandoff(servers))
  if (Buffer.byteLength(raw) > MAX_HANDOFF_BYTES) {
    throw RequestError.invalidParams({}, `MCP server list too large (cap ${MAX_HANDOFF_BYTES} bytes)`)
  }
  return {
    env: { [MCP_SERVERS_ENV]: raw },
    extraArgs: ['--extension', mcpBridgePath()]
  }
}

/** Absolute path of the bridge extension, in dist/ and src/ layouts. */
export function mcpBridgePath(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [join(here, 'acp', 'pi-mcp-bridge.js'), join(here, 'pi-mcp-bridge.ts')]
  const found = candidates.find(candidate => existsSync(candidate))
  if (!found) throw RequestError.internalError({}, 'Bundled MCP bridge extension not found alongside pi-acp')
  return found
}
