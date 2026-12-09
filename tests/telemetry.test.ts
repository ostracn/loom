import { expect, test } from 'claude-code/testing'
import { LogWriter, utf8Len } from '../hooks/log'
import { apiKind } from '../hooks/errors'
import { agent, edit, f, read, sim, X } from './helpers'

const SECRET = ['PROMPT-SECRET', 'OUTPUT-SECRET', 'FILE-SECRET']

function logged(s: ReturnType<typeof sim>) {
  const files = new Map<string, string>()
  const debug: string[] = []
  s.g.tel.target = () => ({ dir: X + '/.loom/logs', sessionId: 'S1' })
  s.g.tel.write = async (p, t) => void files.set(p, t)
  s.g.tel.debug = t => void debug.push(t)
  const recs = () => [...files.values()].flatMap(t => t.split('\n').filter(Boolean).map(l => JSON.parse(l)))
  return { files, debug, recs }
}

const usage = (i: number, o: number) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: 5, cache_creation_input_tokens: 2, model: 'haiku' })

test('turn recorded: count, duration and tokens include it', () => {
  const s = sim([agent('a1', 'builder')])
  s.g.tel.turn({ agentId: 'a1', durationMs: 1000, reason: 'answer', usage: usage(10, 20) })
  s.g.tel.turn({ agentId: 'a1', durationMs: 3000, reason: 'answer', usage: usage(1, 2) })
  s.g.tel.step('a1')
  const m = s.g.tel.metrics.agents.get('a1')!
  expect([m.turns, m.activeMs, m.turnMaxMs, m.steps]).toEqual([2, 4000, 3000, 1])
  expect(s.g.tel.metrics.turnMeanMs(m)).toBe(2000)
  expect([m.input, m.output, m.cacheRead, m.cacheWrite]).toEqual([11, 22, 10, 4])
  expect(m.role).toBe('builder')
  expect(m.instance).toBe('builder#1')
})

test('agent metrics: tools, claims, denies, messages, cost', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(f(X, 'a.ts'), 'x')
  await read(s, 'a2', f(X, 'a.ts'))
  await edit(s, 'a1', f(X, 'a.ts'), 'y')
  await edit(s, 'a2', f(X, 'a.ts'), 'z', { tool: 'Write' })
  s.g.bus.emit({ type: 'tool', agentId: 'a1', tool: 'Edit', ms: 40, isError: false })
  s.g.bus.emit({ type: 'tool', agentId: 'a1', tool: 'Bash', ms: 60, isError: true })
  await s.g.message('a1', 'direct', { agent: 'a2' }, 'hi', async () => ({ isDelivered: true }))
  s.g.tel.sample([{ id: 'a1', type: 'loom:builder', status: 'running', model: 'haiku', cost: { usd: 0.02 } }])
  const a = s.g.tel.metrics.agents.get('a1')!
  const b = s.g.tel.metrics.agents.get('a2')!
  expect(a.claims).toBe(1)
  expect(b.deniedStale).toBe(1)
  expect(a.toolCalls).toEqual({ Edit: 1, Bash: 1 })
  expect([a.toolErrors, a.toolMs]).toEqual([1, 100])
  expect([a.sent, b.received]).toEqual([1, 1])
  expect([a.model, a.costUsd, a.costUnknown]).toEqual(['haiku', 0.02, false])
})

test('stale denials are counted per agent', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(f(X, 'a.ts'), 'x')
  await read(s, 'a2', f(X, 'a.ts'))
  await edit(s, 'a1', f(X, 'a.ts'), 'y')
  s.g.release('a1', f(X, 'a.ts'))
  await edit(s, 'a2', f(X, 'a.ts'), 'z', { tool: 'Write' })
  expect(s.g.tel.metrics.agents.get('a2')!.deniedStale).toBe(1)
})

test('session total: three agents at $0.02 cost $0.06, beside the main cost', async () => {
  const s = sim([])
  const list = ['a', 'b', 'c'].map((id, i) => ({ id, type: i < 2 ? 'loom:builder' : 'loom:tester', status: 'running', cost: { usd: 0.02 } }))
  await s.g.syncAgents(list)
  s.g.tel.session({ cost: { usd: 0.5 }, rateLimits: [{ kind: 'five_hour', percentUsed: 40 }] })
  const t = s.g.tel.summary()
  expect(t.costUsd).toBe(0.06)
  expect(t.mainCostUsd).toBe(0.5)
  expect(t.spawnsByRole).toEqual({ builder: 2, tester: 1 })
  expect(t.peakConcurrent).toBe(3)
  expect(t.rateLimits[0]!.percentUsed).toBe(40)
  expect(t.costIsEstimate).toBe(true)
  s.clock.t += 5000
  expect(s.g.tel.summary().wallMs).toBeGreaterThanOrEqual(0)
})

test('peak concurrency is a high-water mark', async () => {
  const s = sim([])
  const run = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, type: 'loom:builder', status: 'running' }))
  await s.g.syncAgents(run(3))
  await s.g.syncAgents([{ id: 'p0', type: 'loom:builder', status: 'completed' }])
  expect(s.g.tel.metrics.peak).toBe(3)
})

test('an unknown price is unknown, not zero', async () => {
  const s = sim([])
  await s.g.syncAgents([{ id: 'a', type: 'loom:builder', status: 'running' }, { id: 'b', type: 'loom:builder', status: 'running', cost: { usd: 0.01, hasUnknownPrice: true } }])
  expect(s.g.tel.metrics.agents.get('a')!.costUsd).toBe(undefined)
  expect(s.g.tel.metrics.agents.get('a')!.costUnknown).toBe(true)
  expect(s.g.tel.summary().costUnknown).toBe(true)
  expect(s.g.tel.summary().mainCostUnknown).toBe(true)
})

test('log survives the session: a record per turn and agent, plus a summary', async () => {
  const s = sim([agent('a1', 'builder')])
  const L = logged(s)
  s.g.tel.turn({ agentId: 'a1', durationMs: 10, reason: 'answer', usage: usage(1, 1), turnId: 't1' })
  s.g.tel.turn({ agentId: 'a1', durationMs: 10, reason: 'answer', usage: usage(1, 1), turnId: 't2' })
  s.g.tel.report('a1', 'completed')
  await s.g.tel.end('exit')
  const t = L.recs().map(r => r.type)
  expect(t.filter(x => x === 'turn').length).toBe(2)
  expect(t).toContain('agent')
  expect(t[t.length - 1]).toBe('session')
  expect([...L.files.keys()]).toEqual([X + '/.loom/logs/S1.0.jsonl'])
  expect(L.recs().find(r => r.type === 'turn').costIsEstimate).toBe(true)
})

test('records hold ids, counts and durations only: no prompt, output or file text', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  const L = logged(s)
  s.fs.set(f(X, 'a.ts'), SECRET[2]!)
  await read(s, 'a1', f(X, 'a.ts'))
  await read(s, 'a2', f(X, 'a.ts'))
  await edit(s, 'a1', f(X, 'a.ts'), SECRET[2] + ' changed')
  await edit(s, 'a2', f(X, 'a.ts'), SECRET[2] + ' denied', { tool: 'Write' })
  await s.g.message('a1', 'post', {}, SECRET[0] + ' message text', async () => ({ isDelivered: true }))
  s.g.tel.turn({ agentId: 'a1', durationMs: 5, reason: 'answer', usage: usage(1, 1), answer: SECRET[1], prompt: SECRET[0] } as any)
  s.g.tel.turn({ agentId: 'a1', durationMs: 5, reason: 'refusal', refusal: { category: 'cat', explanation: SECRET[1] } } as any)
  s.g.bus.emit({ type: 'tool', agentId: 'a1', tool: 'Bash', ms: 1, isError: true })
  s.g.tel.apiError('a1', 'rate_limit')
  s.g.tel.report('a1', 'failed')
  await s.g.tel.end('exit')
  const text = [...L.files.values()].join('')
  expect(text.length).toBeGreaterThan(100)
  for (const x of SECRET) expect(text).not.toContain(x)
  for (const x of SECRET) expect(JSON.stringify(s.g.tel.errors.recent())).not.toContain(x)
  expect(L.recs().some(r => r.type === 'message')).toBe(true)
  expect(L.recs().some(r => r.type === 'claim')).toBe(true)
  expect(L.recs().some(r => r.type === 'deny')).toBe(true)
})

test('failed agent: an error record with time, role, instance, worktree, kind and message', async () => {
  const s = sim([agent('a1', 'builder')])
  const L = logged(s)
  s.g.tel.report('a1', 'failed')
  s.g.tel.report('a1', 'stopped')
  const e = s.g.tel.errors.recent()
  expect(e.map(x => x.kind)).toEqual(['agent-stopped', 'agent-failed'])
  expect(e[1]).toMatchObject({ kind: 'agent-failed', role: 'builder', instance: 'builder#1', worktree: X })
  expect(e[1]!.at).toBeGreaterThan(0)
  expect(e[1]!.message.length).toBeGreaterThan(0)
  await s.g.tel.end('exit')
  expect(L.recs().filter(r => r.type === 'error').length).toBe(2)
})

test('every failure kind is recorded', () => {
  const s = sim([agent('a1', 'builder')])
  const t = s.g.tel
  t.turn({ agentId: 'a1', durationMs: 1, reason: 'error' })
  t.turn({ agentId: 'a1', durationMs: 1, reason: 'aborted' })
  t.turn({ agentId: 'a1', durationMs: 1, reason: 'refusal', refusal: { category: 'x' } })
  t.turn({ agentId: 'a1', durationMs: 1, reason: 'answer' })
  s.g.bus.emit({ type: 'tool', agentId: 'a1', tool: 'Read', ms: 1, isError: true })
  for (const k of ['rate_limit', 'overloaded', 'server_error', 'authentication_failed', 'billing_error', 'invalid_request', 'weird']) t.apiError('a1', k)
  t.compaction('a1', 'auto')
  s.g.bus.emit({ type: 'error', where: 'x', message: 'boom' })
  expect(Object.keys(t.errors.counts).sort()).toEqual(
    ['api:auth', 'api:billing', 'api:invalid-request', 'api:overload', 'api:rate-limit', 'api:server', 'api:unknown', 'compaction', 'loom-fault', 'tool-error', 'turn-aborted', 'turn-error', 'turn-refusal'].sort(),
  )
  expect(apiKind('model_not_found')).toBe('api:invalid-request')
})

test('a loom hook fault is in the session log and in the debug log', async () => {
  const s = sim([agent('a1', 'builder')])
  const L = logged(s)
  s.g.bus.emit({ type: 'error', where: 'gate.after', message: 'kaput' })
  await s.g.tel.end('exit')
  expect(L.recs().some(r => r.type === 'error' && r.kind === 'loom-fault' && String(r.message).includes('kaput'))).toBe(true)
  expect(L.debug.join('\n')).toContain('kaput')
})

test('unseen error counter rises and clears', () => {
  const s = sim([agent('a1', 'builder')])
  s.g.tel.report('a1', 'failed')
  s.g.tel.apiError('a1', 'rate_limit')
  expect(s.g.tel.errors.unseen).toBe(2)
  s.g.tel.errors.markSeen()
  expect(s.g.tel.errors.unseen).toBe(0)
  s.g.tel.apiError('a1', 'overloaded')
  expect(s.g.tel.errors.unseen).toBe(1)
  expect(s.g.tel.errors.total).toBe(3)
})

test('disk write fails: agents continue, the failure is reported once', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  const L = logged(s)
  s.g.tel.write = async () => { throw new Error('disk full') }
  expect((await edit(s, 'a1', f(X, 'a.ts'), 'x')).denied).toBe(undefined)
  for (let i = 0; i < 4; i++) {
    s.g.tel.turn({ agentId: 'a1', durationMs: 1, reason: 'answer' })
    s.clock.t += 2000
    await s.g.tel.tick()
  }
  await s.g.tel.end('exit')
  expect((await edit(s, 'a2', f(X, 'b.ts'), 'x')).denied).toBe(undefined)
  expect(s.g.tel.errors.recent().filter(e => e.kind === 'log-failure').length).toBe(1)
  expect(L.debug.filter(d => d.includes('could not write')).length).toBe(1)
})

test('writer: at most one flush a second, rewrites the part file, flushes on demand', async () => {
  const writes: { p: string; t: string }[] = []
  let now = 0
  const w = new LogWriter({ target: () => ({ dir: '/d', sessionId: 'S' }), write: async (p, t) => void writes.push({ p, t }), now: () => now, onFail: () => {} })
  w.push({ n: 1 })
  w.push({ n: 2 })
  w.push({ n: 3 })
  await w.flush(false)
  expect(writes.length).toBe(1)
  now = 500
  w.push({ n: 4 })
  await w.flush(false)
  expect(writes.length).toBe(1)
  now = 1500
  await w.flush(false)
  expect(writes.length).toBe(2)
  expect(writes[1]!.t.split('\n').filter(Boolean).length).toBe(4)
  expect(writes[1]!.p).toBe('/d/S.0.jsonl')
  w.push({ n: 5 })
  await w.flush(true)
  expect(writes.length).toBe(3)
})

test('writer: nothing is written before the session id is known, then it catches up', async () => {
  const writes: string[] = []
  let ready = false
  const w = new LogWriter({ target: () => (ready ? { dir: '/d', sessionId: 'S' } : undefined), write: async (p) => void writes.push(p), now: () => 0, onFail: () => {} })
  w.push({ a: 1 })
  await w.flush(true)
  expect(writes).toEqual([])
  ready = true
  await w.flush(true)
  expect(writes).toEqual(['/d/S.0.jsonl'])
})

test('writer: a part rolls over at the size limit and each part stays under it', async () => {
  const files = new Map<string, string>()
  const w = new LogWriter({ target: () => ({ dir: '/d', sessionId: 'S' }), write: async (p, t) => void files.set(p, t), now: () => 0, onFail: () => {}, maxBytes: 200, minMs: 0 })
  for (let i = 0; i < 30; i++) w.push({ i, pad: 'é'.repeat(10) })
  await w.flush(true)
  expect(files.size).toBeGreaterThan(2)
  expect([...files.keys()].sort()[0]).toBe('/d/S.0.jsonl')
  let n = 0
  for (const t of files.values()) {
    expect(utf8Len(t)).toBeLessThanOrEqual(200)
    n += t.split('\n').filter(Boolean).length
  }
  expect(n).toBe(30)
  expect(w.currentPart).toBe(files.size - 1)
})

test('writer: a throwing sink and an unserialisable record never throw into the caller', async () => {
  let fails = 0
  const w = new LogWriter({ target: () => ({ dir: '/d', sessionId: 'S' }), write: async () => { throw new Error('x') }, now: () => 0, onFail: () => { fails++; throw new Error('sink') }, minMs: 0 })
  const loop: any = {}
  loop.self = loop
  w.push(loop)
  w.push({ ok: 1 })
  await w.flush(true)
  expect(fails).toBeGreaterThan(0)
})

test('main conversation has its own metrics row and counts in the session totals', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(f(X, 'a.ts'), 'x')
  await read(s, 'main', f(X, 'a.ts'))
  await edit(s, 'a1', f(X, 'a.ts'), 'y')
  await edit(s, 'main', f(X, 'a.ts'), 'z', { tool: 'Write' })
  s.g.tel.turn({ agentId: undefined, durationMs: 10, reason: 'end_turn', usage: { input_tokens: 7, output_tokens: 3 } })
  s.g.tel.session({ cost: { usd: 0.5 } })
  const m = s.g.tel.metrics.agents.get('main')!
  expect([m.instance, m.turns, m.input, m.deniedClaim + m.deniedStale, m.costUsd]).toEqual(['main', 1, 7, 1, 0.5])
  const t = s.g.tel.summary()
  expect(t.deniedClaim + t.deniedStale).toBe(1)
  expect(t.turns).toBe(1)
  expect(t.input).toBe(7)
  expect(t.claims).toBe(1)
  expect(t.agents).toBe(1)
  expect(t.spawnsByRole).toEqual({ builder: 1 })
})
