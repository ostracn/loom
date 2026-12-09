import { expect, test } from 'claude-code/testing'

// session-metrics: "tool calls by tool" and "tool time" cover every tool an agent calls, loom's own verbs included.
test('calls to every loom tool are counted in the agent and session tool metrics', async ($, on) => {
  const written = new Map<string, string>()
  on('ui.log', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined as any }))
  on('session.id', () => ({ value: 'SM' }))
  on('session.usage', () => ({ value: <any>{ startedAt: 0, rateLimits: [] } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: <any>[
    { id: 'm1', type: 'loom:code-reviewer', status: 'running', cwd: '/wt/m' },
    { id: 'm2', type: 'loom:tester', status: 'running', cwd: '/wt/m' },
  ] }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('fs.stat', (_, e) => (/wt.m.\.git$/.test(e.path) ? { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } } : ({ deny: 'missing' } as any)))
  on('fs.read', () => ({ deny: 'missing' } as any))
  on('fs.write', (_, e: any) => {
    written.set(e.path, String(e.text))
    return { value: undefined } as any
  })
  on('session.end', (_, e) => ({ sessionId: e.sessionId }) as any)
  await $.session.start({ cwd: '/wt/m', surface: 'terminal', isInteractive: true })
  const calls = [
    { tool: 'mcp__loom__loom_post', kind: 'finding', text: 'finding' },
    { tool: 'mcp__loom__loom_send', text: 'hi', to: 'tester#1' },
    { tool: 'mcp__loom__loom_inbox' },
    { tool: 'mcp__loom__loom_release', path: '/wt/m/none.ts' },
  ]
  for (const c of calls) await ($.tool.call as any)({ ...c, agentId: 'm1' })
  await ($.session.end as any)({ reason: 'exit', sessionId: 'SM' })
  const key = [...written.keys()].find(k => /wt.m.\.loom.logs.SM\.0\.jsonl$/.test(k))
  expect(key).toBeDefined()
  const recs = (written.get(key!) ?? '').split('\n').filter(Boolean).map(l => JSON.parse(l))
  const tools = recs.filter(r => r.type === 'tool' && r.agentId === 'm1').map(r => r.tool).sort()
  expect(tools).toEqual(calls.map(c => c.tool).sort())
  const session = recs.find(r => r.type === 'session')
  expect(session.toolCalls).toBe(calls.length)
})
