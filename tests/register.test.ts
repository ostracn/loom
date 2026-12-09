import { expect, test } from 'claude-code/testing'

const A = '/wt/x/src/a.ts'

test('session start registers the loom tools and the gate denies a second writer', async ($, on) => {
  const registered: string[] = []
  const files = new Map<string, string>()
  on('clock.every', () => ({ value: undefined as any }))
  on('ui.log', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => {
    registered.push(e.name)
    return { value: { tool: 'mcp__loom__' + e.name } }
  })
  on('agent.list', () => ({ value: <any>[
    { id: 'a1', type: 'loom:builder', status: 'running', cwd: '/wt/x' },
    { id: 'a2', type: 'loom:tester', status: 'running', cwd: '/wt/x' },
  ] }))
  on('fs.stat', (_, e) => (files.has(e.path) ? { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } } : { deny: 'missing' }) as any)
  on('fs.read', (_, e) => ({ value: files.get(e.path) ?? '' }))
  on('tool.call', (_, e) => {
    files.set((e as any).file_path, 'text')
    return { result: {} }
  })
  await $.session.start({ cwd: '/wt/x', surface: 'terminal', isInteractive: true })
  expect(registered.sort()).toEqual(['loom_announce', 'loom_inbox', 'loom_release', 'loom_send'])
  const first = await $.tool.call({ tool: 'Edit', file_path: A, old_string: 'a', new_string: 'b', agentId: 'a1' })
  expect(first.deny).toBe(undefined)
  const second = await $.tool.call({ tool: 'Edit', file_path: A, old_string: 'a', new_string: 'b', agentId: 'a2' })
  expect(String(second.deny ?? second.text)).toContain('builder#1')
})

test('loom tools: announce reports honest delivery, spoofed from is ignored, release by non-holder fails', async ($, on) => {
  const sent: any[] = []
  on('ui.log', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined as any }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: <any>[
    { id: 'b1', type: 'loom:builder', status: 'running', cwd: '/wt/q' },
    { id: 'b2', type: 'loom:tester', status: 'running', cwd: '/wt/q' },
  ] }))
  on('session.send', (_, e: any) => {
    sent.push(e)
    return e.to === 'b2' ? { isDelivered: false as const, reason: 'refused' } : { isDelivered: true as const }
  })
  await $.session.start({ cwd: '/wt/q', surface: 'terminal', isInteractive: true })
  const r: any = await ($.tool.call as any)({ tool: 'mcp__loom__loom_announce', text: 'I am main', from: 'main', agentId: 'b1' })
  expect(String(r.result ?? r.text)).toContain('Not delivered to 1: tester#1 (refused)')
  expect(sent[0].text).toContain('from builder#1')
  const rel: any = await ($.tool.call as any)({ tool: 'mcp__loom__loom_release', path: '/wt/q/a.ts', agentId: 'b2' })
  expect(String(rel.deny ?? rel.text)).toContain('no claim')
})
