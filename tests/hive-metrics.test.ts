import { expect, test } from 'claude-code/testing'
import { pct, cacheHit } from '../hooks/metrics'
import { agent, edit, f, sim, X } from './helpers'

const ok = async () => ({ isDelivered: true })
const rows = (s: ReturnType<typeof sim>) => {
  const files = new Map<string, string>()
  s.g.tel.target = () => ({ dir: X + '/.loom/logs', sessionId: 'S1' })
  s.g.tel.write = async (p, t) => void files.set(p, t)
  return () => [...files.values()].flatMap(t => t.split('\n').filter(Boolean).map(l => JSON.parse(l)))
}

test('percentiles use nearest rank and say null when empty', () => {
  const xs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
  expect([pct(xs, 50), pct(xs, 95), pct([7], 95), pct([], 50)]).toEqual([50, 100, 7, null])
})

test('post-to-reply latency: a reply 4s after its plan records 4000, the first reply only, never the author', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester'), agent('a3', 'reviewer')])
  await s.g.post('a1', { kind: 'plan', text: 'p' }, ok)
  s.clock.t += 4000
  await s.g.post('a2', { kind: 'reply', text: 'agree', re: 'anon-1' }, ok)
  s.clock.t += 9000
  await s.g.post('a3', { kind: 'reply', text: 'late', re: 'anon-1' }, ok)
  await s.g.post('a1', { kind: 'reply', text: 'self', re: 'anon-1' }, ok)
  await s.g.post('a1', { kind: 'idea', text: 'q' }, ok)
  s.clock.t += 1000
  await s.g.post('a1', { kind: 'reply', text: 'to myself', re: 'anon-5' }, ok)
  const t = s.g.tel.summary()
  expect(s.g.tel.metrics.postReplyMs).toEqual([4000])
  expect([t.replyP50Ms, t.replyP95Ms]).toEqual([4000, 4000])
  expect(t.posts).toBe(6)
  expect(t.postsByKind).toEqual({ plan: 1, reply: 4, idea: 1 })
  expect(s.g.tel.metrics.agents.get('a1')!.posts).toBe(4)
})

test('turnsPerAgent averages subagent turns only; wakes start at zero', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  for (const id of ['a1', 'a1', 'a1', 'a2', undefined, undefined]) s.g.tel.turn({ agentId: id, durationMs: 10, reason: 'answer' })
  const t = s.g.tel.summary()
  expect([t.turnsPerAgent, t.wakes]).toEqual([2, 0])
})

test('cost per changed file, per post and per agent; cache hit rate; no text in the records', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  const recs = rows(s)
  await edit(s, 'a1', f(X, 'a.ts'), 'one')
  await edit(s, 'a1', f(X, 'a.ts'), 'two')
  await edit(s, 'a2', f(X, 'b.ts'), 'three')
  await s.g.post('a1', { kind: 'finding', text: 'SECRET-POST-TEXT' }, ok)
  s.g.tel.sample([
    { id: 'a1', type: 'loom:builder', status: 'running', cost: { usd: 0.03 } },
    { id: 'a2', type: 'loom:tester', status: 'running', cost: { usd: 0.01 } },
  ])
  s.g.tel.turn({ agentId: 'a1', durationMs: 100, reason: 'answer', usage: { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 300, cache_creation_input_tokens: 100 } })
  const t = s.g.tel.summary()
  expect(t.changedFiles).toBe(2)
  expect(t.costPerChangedFileUsd).toBe(0.02)
  expect(t.costPerPostUsd).toBe(0.04)
  expect(t.cacheHitRate).toBe(0.6)
  s.g.tel.report('a1', 'completed')
  await s.g.tel.end('exit')
  const a = recs().find(r => r.type === 'agent' && r.id === 'a1')
  expect([a.changedFiles, a.costPerChangedFileUsd, a.costPerPostUsd, a.cacheHitRate]).toEqual([1, 0.03, 0.03, 0.6])
  const session = recs().find(r => r.type === 'session')
  expect([session.changedFiles, session.costPerChangedFileUsd, session.cacheHitRate, session.posts]).toEqual([2, 0.02, 0.6, 1])
  const post = recs().find(r => r.type === 'post')
  expect(post).toMatchObject({ kind: 'finding', fromId: 'a1', replyMs: null })
  expect(JSON.stringify(recs())).not.toContain('SECRET-POST-TEXT')
})

test('no cost, no files, no tokens: the ratios are null, never NaN or a divide by zero', () => {
  const s = sim([agent('a1', 'builder')])
  const t = s.g.tel.summary()
  expect([t.costPerChangedFileUsd, t.costPerPostUsd, t.cacheHitRate, t.turnP50Ms, t.firstToolP50Ms, t.replyP50Ms]).toEqual([null, null, null, null, null, null])
  expect(cacheHit({ input: 0, cacheRead: 0, cacheWrite: 0 })).toBe(null)
})

test('spawn-to-first-tool and the p50 and p95 of turns and tools', async () => {
  const s = sim([])
  await s.g.noteSpawn({ id: 'a1', type: 'loom:builder', status: 'running', cwd: X })
  s.clock.t += 250
  s.g.bus.emit({ type: 'tool', agentId: 'a1', tool: 'mcp__loom__loom_post', ms: 50, isError: false })
  s.clock.t += 5000
  s.g.bus.emit({ type: 'tool', agentId: 'a1', tool: 'Read', ms: 900, isError: false })
  for (let i = 1; i <= 10; i++) s.g.tel.turn({ agentId: 'a1', durationMs: i * 10, reason: 'answer' })
  const m = s.g.tel.metrics.agents.get('a1')!
  expect(m.firstToolMs).toBe(200)
  const t = s.g.tel.summary()
  expect([t.turnP50Ms, t.turnP95Ms]).toEqual([50, 100])
  expect([t.toolP50Ms, t.toolP95Ms]).toEqual([50, 900])
  expect([t.firstToolP50Ms, t.firstToolP95Ms]).toEqual([200, 200])
})

test('forks are counted, the main conversation is not an agent with a first tool, plan refusals are counted', async () => {
  const s = sim([agent('a1', 'builder')], { plan: true })
  await s.g.noteSpawn({ id: 'c1', type: 'loom:code-searcher', status: 'running', cwd: X, parentId: 'a1' })
  await s.g.noteSpawn({ id: 'c2', type: 'loom:code-searcher', status: 'running', cwd: X })
  s.g.bus.emit({ type: 'tool', agentId: 'main', tool: 'Read', ms: 1, isError: false })
  await s.g.before({ tool: 'Read', agentId: 'a1', file_path: f(X, 'a.ts') })
  const t = s.g.tel.summary()
  expect(t.forks).toBe(1)
  expect(s.g.tel.metrics.agents.get('main')!.firstToolMs).toBe(undefined)
  expect(t.deniedPlan).toBe(1)
})
