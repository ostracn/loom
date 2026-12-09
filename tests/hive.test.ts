import { expect, test } from 'claude-code/testing'
import { Gate } from '../hooks/gate'
import { DIGEST_MARK, Hive, HIVE_CAP } from '../hooks/hive'
import { withDigest, withRules } from '../hooks/rules'
import { MAIN } from '../hooks/registry'
import { mainWorktree } from '../hooks/worktree'
import { agent, call, f, sim, X, Y } from './helpers'

const sender = () => {
  const sent: { to: string; text: string }[] = []
  return { sent, send: async (to: string, text: string) => (sent.push({ to, text }), { isDelivered: true as boolean, reason: undefined as string | undefined }) }
}
const world = (plan = false) => sim([agent('a1', 'builder', X), agent('a2', 'tester', X), agent('a3', 'tester', Y), agent('a4', 'reviewer', Y)], { plan })

test('plan before tools: a loom agent is refused until it posts a plan, loom tools are always allowed', async () => {
  const s = sim([agent('a1', 'builder')], { plan: true })
  s.g.registry.update([agent('a1', 'builder'), { id: 'g1', type: 'general-purpose', status: 'running', cwd: X }], s.clock.t)
  const refused = await call(s, { tool: 'Read', agentId: 'a1', file_path: f(X, 'a.ts') })
  expect(refused.denied).toContain('post your plan first')
  expect(refused.denied).toContain('loom_post kind=plan')
  expect((await call(s, { tool: 'Bash', agentId: 'a1' })).denied).toContain('post your plan first')
  expect((await s.g.before({ tool: 'mcp__loom__loom_hive', agentId: 'a1' }) as any).deny).toBe(undefined)
  expect((await call(s, { tool: 'Read', agentId: undefined, file_path: f(X, 'a.ts') })).denied).toBe(undefined)
  expect((await call(s, { tool: 'Read', agentId: 'g1', file_path: f(X, 'a.ts') })).denied).toBe(undefined)
  const posted = await s.g.post('a1', { kind: 'idea', text: 'not a plan' }, sender().send)
  expect(posted.ok).toBe(true)
  expect((await call(s, { tool: 'Read', agentId: 'a1', file_path: f(X, 'a.ts') })).denied).toContain('post your plan first')
  await s.g.post('a1', { kind: 'plan', text: 'add sub()', files: ['src/math.js'] }, sender().send)
  expect((await call(s, { tool: 'Read', agentId: 'a1', file_path: f(X, 'a.ts') })).denied).toBe(undefined)
  expect(s.events.some(e => e.type === 'deny' && e.kind === 'plan')).toBe(true)
})

test('a fork child of a loom agent is a loom agent: it is refused until it posts a plan', async () => {
  const s = sim([agent('a1', 'builder')], { plan: true })
  await s.g.noteSpawn({ id: 'c1', type: 'fork', status: 'running', cwd: X, parentId: 'a1', loom: true })
  expect(s.g.registry.get('c1').isLoom).toBe(true)
  expect(s.g.registry.get('c1').parentId).toBe('a1')
  expect((await call(s, { tool: 'Read', agentId: 'c1', file_path: f(X, 'a.ts') })).denied).toContain('post your plan first')
  await s.g.syncAgents([{ id: 'c1', type: 'fork', status: 'running', cwd: X, parentId: 'a1' }])
  expect(s.g.registry.get('c1').isLoom).toBe(true)
})

test('a post reaches every other live agent in any worktree, with its id and how to reply', async () => {
  const s = world()
  const m = sender()
  const r = await s.g.post('a1', { kind: 'plan', text: 'add sub()', files: ['src/math.js'] }, m.send)
  expect(m.sent.map(x => x.to).sort()).toEqual(['a2', 'a3', 'a4'])
  expect(m.sent[0]!.text).toContain('[loom hive #1 plan from builder#1] add sub()')
  expect(m.sent[0]!.text).toContain('src/math.js')
  expect(m.sent[0]!.text).toContain('reply: loom_post kind=reply re=1')
  expect(r.ok && r.text).toContain('Posted #1')
  expect(s.g.hive.posts[0]).toMatchObject({ id: 1, from: 'builder#1', role: 'builder', kind: 'plan', files: ['src/math.js'] })
})

test('a reply is marked for the author of the post it answers and threads under it', async () => {
  const s = world()
  const m = sender()
  await s.g.post('a1', { kind: 'plan', text: 'add sub()' }, m.send)
  m.sent.length = 0
  await s.g.post('a2', { kind: 'reply', text: 'agree', re: 1 }, m.send)
  expect(m.sent.find(x => x.to === 'a1')!.text).toContain('reply to your post #1 from tester#1')
  expect(m.sent.find(x => x.to === 'a3')!.text).toContain('reply to #1 from tester#1')
  expect(s.g.hive.posts[1]).toMatchObject({ kind: 'reply', re: 1 })
  expect(s.g.hive.query({ query: 'agree' })[0]!.re).toBe(1)
})

test('main gets decisions, questions and replies to its own posts as notices; the Mailbox shows every post', async () => {
  const s = world()
  const m = sender()
  await s.g.post('a1', { kind: 'finding', text: 'parser leaks' }, m.send)
  await s.g.post('a1', { kind: 'idea', text: 'maybe cache' }, m.send)
  expect(s.g.deliver(undefined)).toEqual([])
  await s.g.post('a1', { kind: 'decision', text: 'use esm' }, m.send)
  await s.g.post('a2', { kind: 'question', text: 'which node?' }, m.send)
  const n = s.g.deliver(undefined)
  expect(n.length).toBe(2)
  expect(n[0]).toContain('decision from builder#1')
  expect(n[1]).toContain('question from tester#1')
  const mine = await s.g.post(undefined, { kind: 'plan', text: 'ship it' }, m.send)
  expect(mine.ok).toBe(true)
  await s.g.post('a3', { kind: 'reply', text: 'ok', re: 5 }, m.send)
  expect(s.g.deliver(undefined)[0]).toContain('reply to your post #5')
  expect(s.g.mailbox.messages.length).toBe(6)
  expect(s.g.mailbox.messages.every(x => x.kind === 'post' && x.to.includes(MAIN) === (x.fromId !== MAIN))).toBe(true)
})

test('a bad post is refused and stores nothing', async () => {
  const s = world()
  const m = sender()
  const bad = [
    { kind: 'shout', text: 'x' },
    { kind: 'plan', text: '   ' },
    { kind: 'reply', text: 'x' },
    { kind: 'reply', text: 'x', re: 99 },
    { kind: 'finding', text: 'x', re: 99 },
  ]
  for (const b of bad) expect((await s.g.post('a1', b, m.send)).ok).toBe(false)
  expect(s.g.hive.posts).toEqual([])
  expect(m.sent).toEqual([])
})

test('the hive is saved in the main worktree, shared by every worktree, and reloaded by a new session', async () => {
  const s = world()
  s.fs.set(Y + '/.git', 'gitdir: ' + X + '/.git/worktrees/y\n')
  const writes = new Map<string, string>()
  s.g.hiveWrite = async (p, t) => void writes.set(p, t)
  s.g.registry.setMain(Y, s.clock.t)
  await s.g.openHive()
  expect(s.g.hivePath).toBe(X + '/.loom/hive.jsonl')
  await s.g.post('a1', { kind: 'decision', text: 'use esm', files: ['src/a.js'] }, sender().send)
  await s.g.post('a2', { kind: 'finding', text: 'leak' }, sender().send)
  expect([...writes.keys()]).toEqual([X + '/.loom/hive.jsonl'])
  const saved = writes.get(X + '/.loom/hive.jsonl')!
  expect(saved.trim().split('\n').length).toBe(2)
  const second = sim([], { plan: true })
  second.fs.set(X + '/.loom/hive.jsonl', saved)
  await second.g.openHive()
  expect(second.g.hive.posts.map(p => p.text)).toEqual(['use esm', 'leak'])
  const next = await second.g.post(undefined, { kind: 'idea', text: 'new' }, sender().send)
  expect(next.ok && next.post.id).toBe(3)
  expect(second.g.hive.digest()).toContain('use esm')
})

test('a hive file with junk lines loads what is valid; a failing write is a fault, not a crash', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(X + '/.loom/hive.jsonl', ['{"id":4,"at":1,"from":"x#1","role":"x","kind":"plan","text":"ok"}', 'garbage', '{"id":"x"}', '{"id":9,"kind":"nope","text":"t","from":"y"}', ''].join('\n'))
  s.g.hiveWrite = async () => {
    throw new Error('disk full')
  }
  await s.g.openHive()
  expect(s.g.hive.posts.map(p => p.id)).toEqual([4])
  const r = await s.g.post('a1', { kind: 'idea', text: 'next' }, sender().send)
  expect(r.ok && r.post.id).toBe(5)
  expect(s.events.some(e => e.type === 'error' && e.where === 'hive.write' && /disk full/.test(e.message))).toBe(true)
})

test('main worktree: a linked worktree points at the common dir parent, anything else is its own root', async () => {
  const files: Record<string, string> = { '/r/wt/.git': 'gitdir: /r/main/.git/worktrees/wt', '/r/rel/.git': 'gitdir: ../main/.git/worktrees/rel', '/r/sub/.git': 'gitdir: /r/main/.git/modules/sub' }
  const read = async (p: string) => files[p] ?? null
  expect(await mainWorktree('/r/wt', read)).toBe('/r/main')
  expect(await mainWorktree('/r/rel', read)).toBe('/r/main')
  expect(await mainWorktree('/r/sub', read)).toBe('/r/sub')
  expect(await mainWorktree('/r/main', read)).toBe('/r/main')
  expect(await mainWorktree('/r/none', async () => { throw new Error('x') })).toBe('/r/none')
})

test('the hive keeps the newest 500 entries and ids keep rising', () => {
  const h = new Hive()
  for (let i = 0; i < HIVE_CAP + 5; i++) h.add({ at: i, from: 'a#1', role: 'a', kind: 'idea', text: 'n' + i })
  expect(h.posts.length).toBe(HIVE_CAP)
  expect(h.posts[0]!.id).toBe(6)
  expect(h.posts.at(-1)!.id).toBe(HIVE_CAP + 5)
  const again = new Hive()
  again.load(h.serialize())
  expect(again.posts.length).toBe(HIVE_CAP)
  expect(again.add({ at: 0, from: 'a#1', role: 'a', kind: 'idea', text: 'z' }).id).toBe(HIVE_CAP + 6)
  const big = new Hive()
  big.load(Array.from({ length: 600 }, (_, i) => JSON.stringify({ id: i + 1, at: 0, from: 'a', role: 'a', kind: 'idea', text: 't' })).join('\n'))
  expect(big.posts.length).toBe(HIVE_CAP)
  expect(big.posts[0]!.id).toBe(101)
})

test('read by file: relative and absolute paths match, text and limit filter too', () => {
  const h = new Hive()
  const add = (text: string, files?: string[]) => h.add({ at: 0, from: 'a#1', role: 'a', kind: 'finding', text, files })
  add('math bug', ['src/math.js'])
  add('other', ['src/io.js'])
  add('mentions src/math.js in text')
  add('abs path', ['C:/repo/src/math.js'])
  expect(h.query({ file: 'src/math.js' }).map(p => p.text)).toEqual(['math bug', 'mentions src/math.js in text', 'abs path'])
  expect(h.query({ file: './src/io.js' }).map(p => p.text)).toEqual(['other'])
  expect(h.query({ file: 'src/none.js' })).toEqual([])
  expect(h.query({ query: 'OTHER' }).length).toBe(1)
  expect(h.query({ limit: 2 }).map(p => p.id)).toEqual([3, 4])
  expect(h.query({ file: 'src/math.js', query: 'abs' }).length).toBe(1)
})

test('the digest puts decisions first, stays within 1500 characters and says when the hive is empty', () => {
  const h = new Hive()
  expect(h.digest()).toContain('empty')
  h.add({ at: 0, from: 'a#1', role: 'a', kind: 'decision', text: 'ALWAYS use esm' })
  for (let i = 0; i < 80; i++) h.add({ at: 0, from: 'b#1', role: 'b', kind: 'idea', text: 'chatter number ' + i + ' '.repeat(5) + 'x'.repeat(100) })
  const d = h.digest()
  expect(d.startsWith(DIGEST_MARK)).toBe(true)
  expect(d.length).toBeLessThanOrEqual(1500)
  const lines = d.split('\n')
  expect(lines[2]).toContain('ALWAYS use esm')
  expect(d).toContain('chatter number 79')
  expect(d).not.toContain('chatter number 0 ')
})

test('the spawn prompt carries the rules and the digest once; a fork of a loom agent gets the digest only', () => {
  const h = new Hive()
  h.add({ at: 0, from: 'a#1', role: 'a', kind: 'decision', text: 'use esm' })
  const out = withRules('Fix it.', 'loom:bugfixer', h.digest())
  expect(out).toContain('use esm')
  expect(out.split(DIGEST_MARK).length).toBe(2)
  expect(withRules(out, 'loom:bugfixer', h.digest())).toBe(out)
  expect(withRules('Fix it.', 'general-purpose', h.digest())).toBe('Fix it.')
  const fk = withDigest('Research X.', h.digest())
  expect(fk).toContain('use esm')
  expect(fk).not.toContain('Loom rules')
  expect(withDigest(fk, h.digest())).toBe(fk)
})

test('gate.hive is per gate: a second gate starts empty', () => {
  expect(new Gate({ read: async () => null, now: () => 0, exists: async () => false }).hive.posts).toEqual([])
})
