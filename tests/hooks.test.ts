import { expect, test } from 'claude-code/testing'
import { LogWriter } from '../hooks/log'

const PANE = { plugin: 'loom', component: 'Pane', requestId: 'loom', surface: 'terminal', props: { title: 'loom', isFocused: false, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const

function boot(on: any, extra: { logs?: string[]; written?: Map<string, string> } = {}) {
  const written = extra.written ?? new Map<string, string>()
  on('ui.log', (_: any, e: any) => {
    extra.logs?.push(String(e.text ?? e.message ?? e))
    return { value: undefined }
  })
  on('clock.every', () => ({ value: undefined as any }))
  on('command.register', () => ({ value: { command: 'loom' } }))
  on('session.id', () => ({ value: 'SH' }))
  on('session.usage', () => ({ value: <any>{ startedAt: 0, rateLimits: [] } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', (_: any, e: any) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('fs.stat', (_: any, e: any) => (/wt.h.\.git$/.test(e.path) ? { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } } : ({ deny: 'missing' } as any)))
  on('fs.read', () => ({ deny: 'missing' } as any))
  on('fs.write', (_: any, e: any) => {
    written.set(e.path, String(e.text))
    return { value: undefined } as any
  })
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }) as any)
  return written
}
const recs = (w: Map<string, string>) => [...w.entries()].filter(([k]) => /SH\.\d+\.jsonl$/.test(k)).flatMap(([, t]) => t.split('\n').filter(Boolean).map(l => JSON.parse(l)))

test('a denied tool call and the fail-closed fallback are counted as tool calls with a denied flag', async ($, on) => {
  const w = boot(on)
  on('agent.list', () => ({ value: <any>[{ id: 'h1', type: 'loom:builder', status: 'running', cwd: '/wt/h' }, { id: 'h2', type: 'loom:tester', status: 'running', cwd: '/wt/h' }] }))
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/wt/h', surface: 'terminal', isInteractive: true })
  const call = $.tool.call as any
  for (const a of ['h1', 'h2']) await call({ tool: 'mcp__loom__loom_post', kind: 'plan', text: 'go', agentId: a })
  await call({ tool: 'Edit', file_path: '/wt/h/a.ts', agentId: 'h1' })
  const denied: any = await call({ tool: 'Edit', file_path: '/wt/h/a.ts', agentId: 'h2' })
  expect(denied.deny).toBeDefined()
  await ($.session.end as any)({ reason: 'exit', sessionId: 'SH' })
  const tools = recs(w).filter(r => r.type === 'tool' && r.tool === 'Edit')
  expect(tools.map(r => [r.agentId, r.denied])).toEqual([['h1', false], ['h2', true]])
  expect(recs(w).find(r => r.type === 'session').toolCalls).toBe(4)
  expect(recs(w).filter(r => r.type === 'error' && r.kind === 'tool-error')).toEqual([])
})

test('a hook fault is recorded as a loom-fault in the session log and the debug log, and never throws', async ($, on) => {
  const logs: string[] = []
  const w = boot(on, { logs })
  on('agent.list', () => {
    throw new Error('list-boom')
  })
  on('session.compact', () => {
    throw new Error('compact-boom')
  })
  on('turn.complete', () => {
    throw new Error('turn-boom')
  })
  await $.session.start({ cwd: '/wt/h', surface: 'terminal', isInteractive: true })
  await ($.tool.call as any)({ tool: 'Read', file_path: '/wt/h/a.ts', agentId: 'h1' }).catch(() => {})
  await ($.session.compact as any)({ trigger: 'manual', agentId: undefined }).catch(() => {})
  await ($.turn.complete as any)({ agentId: undefined, durationMs: 1, reason: 'answer', answer: '', isAborted: false, turnId: 't', usage: { input_tokens: 1, output_tokens: 1 } }).catch(() => {})
  await ($.session.end as any)({ reason: 'exit', sessionId: 'SH' })
  const faults = recs(w).filter(r => r.type === 'error' && r.kind === 'loom-fault').map(r => r.message)
  expect(faults.join('\n')).toMatch(/registry.refresh/)
  expect(faults.join('\n')).toMatch(/session.compact/)
  expect(faults.join('\n')).toMatch(/turn.complete/)
  expect(logs.join('\n')).toContain('session.compact')
})

test('a peer message to the main conversation shows in the Mailbox and still reaches main', async ($, on) => {
  boot(on)
  on('session.receive', (_: any, e: any) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/wt/h', surface: 'terminal', isInteractive: true })
  const recv = $.session.receive as any
  const r: any = await recv({ origin: { kind: 'peer' }, text: 'PEER-HELLO' })
  expect(r.text).toBe('PEER-HELLO')
  await recv({ origin: { kind: 'peer' }, text: 'FOR-AGENT', agentId: 'h1' })
  await recv({ origin: { kind: 'task-notification' }, text: 'RELAY' })
  const ui = await $.ui.mount(PANE as any)
  await ui.press({ key: 'mailbox' })
  const mail = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join('\n')
  expect(mail).toContain('PEER-HELLO')
  expect(mail).not.toContain('FOR-AGENT')
  expect(mail).not.toContain('RELAY')
  await ui.unmount()
})

test('host protocol JSON from a peer stays out of the Mailbox, other texts stay in', async ($, on) => {
  boot(on)
  on('session.receive', (_: any, e: any) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/wt/h', surface: 'terminal', isInteractive: true })
  const recv = $.session.receive as any
  const idle = '{"type":"idle_notification","from":"agent-b","result":"IDLE-REPORT"}'
  const r: any = await recv({ origin: { kind: 'peer' }, text: idle })
  expect(r.text).toBe(idle)
  await recv({ origin: { kind: 'peer' }, text: 'PLAIN-TEXT' })
  await recv({ origin: { kind: 'peer' }, text: '[1,2]' })
  await recv({ origin: { kind: 'peer' }, text: '{"a":"NOTYPE"}' })
  await recv({ origin: { kind: 'peer' }, text: '{"type":5,"b":"NUMTYPE"}' })
  const ui = await $.ui.mount(PANE as any)
  await ui.press({ key: 'mailbox' })
  const mail = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join('\n')
  expect(mail).not.toContain('IDLE-REPORT')
  for (const s of ['PLAIN-TEXT', '[1,2]', 'NOTYPE', 'NUMTYPE']) expect(mail).toContain(s)
  await ui.unmount()
})

test('a closed log part whose write fails stays buffered and is retried on the next flush', async () => {
  const files = new Map<string, string>()
  let fail = true
  const w = new LogWriter({ target: () => ({ dir: '/d', sessionId: 'S' }), write: async (p, t) => {
    if (fail && p.endsWith('.0.jsonl')) throw new Error('disk')
    files.set(p, t)
  }, now: () => 0, onFail: () => {}, maxBytes: 60, minMs: 0 })
  for (let i = 0; i < 6; i++) w.push({ i, pad: 'xxxxxxxx' })
  await w.flush(true)
  expect(w.currentPart).toBeGreaterThan(0)
  expect(files.has('/d/S.0.jsonl')).toBe(false)
  fail = false
  await w.flush(true)
  const all = [...files.entries()].sort().flatMap(([, t]) => t.split('\n').filter(Boolean).map(l => JSON.parse(l).i))
  expect(all).toEqual([0, 1, 2, 3, 4, 5])
})

test('a closed part pushed before the log target exists is written once it does', async () => {
  const files = new Map<string, string>()
  let ready = false
  const w = new LogWriter({ target: () => (ready ? { dir: '/d', sessionId: 'S' } : undefined), write: async (p, t) => void files.set(p, t), now: () => 0, onFail: () => {}, maxBytes: 60, minMs: 0 })
  for (let i = 0; i < 6; i++) w.push({ i, pad: 'xxxxxxxx' })
  ready = true
  await w.flush(true)
  const all = [...files.entries()].sort().flatMap(([, t]) => t.split('\n').filter(Boolean).map(l => JSON.parse(l).i))
  expect(all).toEqual([0, 1, 2, 3, 4, 5])
})
