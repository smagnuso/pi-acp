import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import type { McpServer } from '@agentclientprotocol/sdk'
import bridge from '../../src/acp/pi-mcp-bridge.js'
import { MCP_SERVERS_ENV, handoffSpawnArgs, toPiMcpHandoff } from '../../src/acp/mcp-handoff.js'

const stdio = (name: string): McpServer => ({ name, command: '/bin/echo', args: ['hi'], env: [] })

test('toPiMcpHandoff translates stdio and HTTP servers, keeping values literal', () => {
  const { servers, warnings } = toPiMcpHandoff([
    { name: 'probe', command: '/bin/echo', args: ['hi'], env: [{ name: 'A', value: 'a$b' }] },
    { name: 'web', type: 'http', url: 'https://example.com/mcp', headers: [{ name: 'H', value: '!v' }] }
  ])

  assert.deepEqual(servers, [
    { name: 'probe', config: { command: '/bin/echo', args: ['hi'], env: { A: 'a$$b' } } },
    { name: 'web', config: { type: 'http', url: 'https://example.com/mcp', headers: { H: '$!v' } } }
  ])
  assert.deepEqual(warnings, [])
})

test('toPiMcpHandoff skips SSE servers with a warning', () => {
  const { servers, warnings } = toPiMcpHandoff([
    { name: 'stream', type: 'sse', url: 'https://example.com/sse', headers: [] },
    stdio('probe')
  ])

  assert.deepEqual(
    servers.map(s => s.name),
    ['probe']
  )
  assert.match(warnings[0] ?? '', /"stream" skipped.*sse/)
})

test('toPiMcpHandoff makes names pi accepts and keeps them distinct', () => {
  const { servers } = toPiMcpHandoff([stdio('my server'), stdio('my-server'), stdio('my_server')])

  assert.deepEqual(
    servers.map(s => s.name),
    ['my_server', 'my-server_2', 'my_server_3']
  )
})

test('handoffSpawnArgs adds the bridge only when the client sent servers', () => {
  assert.deepEqual(handoffSpawnArgs([]), {})
  const args = handoffSpawnArgs([stdio('probe')])
  assert.equal(args.extraArgs?.[0], '--extension')
  assert.equal(existsSync(args.extraArgs?.[1] ?? ''), true)
})

test('bridge registers servers, removes the env var and survives a reload', () => {
  const registered: string[] = []
  const notices: string[] = []
  const pi: Parameters<typeof bridge>[0] = {
    registerMcpServer: name => {
      if (name === 'bad') throw new Error('nope')
      registered.push(name)
    },
    on: (_event, handler) => handler({}, { ui: { notify: message => notices.push(message) } })
  }
  process.env[MCP_SERVERS_ENV] = JSON.stringify(toPiMcpHandoff([stdio('bad'), stdio('good')]))

  bridge(pi)
  assert.equal(process.env[MCP_SERVERS_ENV], undefined)
  bridge(pi)

  assert.deepEqual(registered, ['good', 'good'])
  assert.match(notices[0] ?? '', /"bad" skipped: nope/)
})
