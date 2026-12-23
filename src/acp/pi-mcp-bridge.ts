/**
 * pi extension, loaded with `--extension`, that registers the ACP client's MCP servers.
 * pi loads this file on its own, so it must stay free of runtime imports.
 */
import type { McpHandoff } from './mcp-handoff.js'

interface BridgeContext {
  ui: { notify(message: string, type: 'warning'): void }
}

interface BridgeApi {
  registerMcpServer?(name: string, config: unknown): void
  on(event: 'session_start', handler: (event: unknown, ctx: BridgeContext) => void): void
}

// Outlives the module, which pi evaluates again on reload.
const store = globalThis as { piAcpMcpHandoff?: string }

export default function (pi: BridgeApi): void {
  // Removed so that the model's shell commands don't inherit the servers' credentials.
  store.piAcpMcpHandoff = process.env.PI_ACP_MCP_SERVERS ?? store.piAcpMcpHandoff
  delete process.env.PI_ACP_MCP_SERVERS
  if (!store.piAcpMcpHandoff) return

  const { servers, warnings } = JSON.parse(store.piAcpMcpHandoff) as McpHandoff
  const problems = [...warnings]
  if (!pi.registerMcpServer) {
    if (servers.length > 0) problems.push('MCP servers skipped: this version of pi has no MCP support')
  } else {
    for (const { name, config } of servers) {
      try {
        pi.registerMcpServer(name, config)
      } catch (error) {
        problems.push(`MCP server "${name}" skipped: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  if (problems.length === 0) return
  pi.on('session_start', (_event, ctx) => {
    for (const problem of problems) ctx.ui.notify(problem, 'warning')
  })
}
