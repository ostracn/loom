import { expect, test } from 'claude-code/testing'
import { agent, edit, f, read, sim, X, Y } from './helpers'

const A = f(X, 'src/a.ts')
const B = f(X, 'src/b.ts')

test('first edit takes the claim, one agent holds many files', async () => {
  const s = sim([agent('a1', 'builder')])
  expect((await edit(s, 'a1', A, 'one')).denied).toBe(undefined)
  expect((await edit(s, 'a1', B, 'two')).denied).toBe(undefined)
  expect(s.g.claims.list().map(c => c.path).sort()).toEqual([A, B])
  expect(s.g.claims.holder(X, A)?.instance).toBe('builder#1')
})

test('every write tool is claimed', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  for (const tool of ['Edit', 'Write', 'MultiEdit']) {
    const p = f(X, tool + '.ts')
    await edit(s, 'a1', p, 'x', { tool })
    expect((await edit(s, 'a2', p, 'y', { tool })).denied).toBe(undefined)
    expect(s.g.claims.holder(X, p)?.holderId).toBe('a1')
  }
  await call2(s)
})
async function call2(s: ReturnType<typeof sim>) {
  const nb = f(X, 'n.ipynb')
  const v = await s.g.before({ tool: 'NotebookEdit', agentId: 'a1', notebook_path: nb })
  expect('deny' in v).toBe(false)
  const w = await s.g.before({ tool: 'NotebookEdit', agentId: 'a2', notebook_path: nb })
  expect('deny' in w).toBe(false)
}

test('second writer is not blocked, the holder keeps the record', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  await edit(s, 'a1', A, 'mine')
  s.clock.t += 12_000
  const r = await edit(s, 'a2', A, 'theirs')
  expect(r.denied).toBe(undefined)
  expect(s.fs.get(A)).toBe('theirs')
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
  expect(s.events.filter(e => e.type === 'claim').length).toBe(1)
  expect(s.events.some(e => e.type === 'deny')).toBe(false)
  await read(s, 'a1', A)
  expect((await edit(s, 'a1', A, 'mine 2')).denied).toBe(undefined)
  expect(s.fs.get(A)).toBe('mine 2')
})

test('same path in two worktrees is claimed separately', async () => {
  const s = sim([agent('a1', 'builder', X), agent('a2', 'tester', Y)])
  expect((await edit(s, 'a1', f(X, 'src/a.ts'), 'x')).denied).toBe(undefined)
  expect((await edit(s, 'a2', 'src/a.ts', 'y')).denied).toBe(undefined)
  expect(s.g.claims.list().length).toBe(2)
})

test('relative paths resolve against the caller worktree', async () => {
  const s = sim([agent('a1', 'builder', X), agent('a2', 'tester', X)])
  await edit(s, 'a1', 'src/../src/a.ts', 'x')
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
  expect((await edit(s, 'a2', A, 'y')).denied).toBe(undefined)
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
})

test('release frees the file, only the holder can release', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  await edit(s, 'a1', A, 'one')
  const bad = s.g.release('a2', A)
  expect(bad.ok).toBe(false)
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
  expect(s.g.release('a1', A).ok).toBe(true)
  expect(s.g.release('a1', A).ok).toBe(false)
  await read(s, 'a2', A)
  expect((await edit(s, 'a2', A, 'two')).denied).toBe(undefined)
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a2')
})

test('idle claims expire and the worktree is told', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  await edit(s, 'a1', A, 'one')
  s.clock.t += 119_000
  expect(s.g.expireIdle()).toBe(0)
  s.clock.t += 2_000
  expect(s.g.expireIdle()).toBe(1)
  expect(s.g.claims.list()).toEqual([])
  expect(s.g.deliver('a2').join('\n')).toContain('released (idle)')
  expect(s.events.some(e => e.type === 'release' && e.reason === 'idle')).toBe(true)
})

test('a write refreshes the idle clock; the timeout is configurable', async () => {
  const s = sim([agent('a1', 'builder')])
  s.g.idleMs = 10_000
  await edit(s, 'a1', A, 'one')
  s.clock.t += 8_000
  await edit(s, 'a1', A, 'two')
  s.clock.t += 8_000
  expect(s.g.expireIdle()).toBe(0)
  s.clock.t += 3_000
  expect(s.g.expireIdle()).toBe(1)
})

test('agent end releases every claim it holds', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  await edit(s, 'a1', A, 'one')
  await edit(s, 'a1', B, 'two')
  expect(s.g.agentEnded('a1')).toBe(2)
  expect(s.g.claims.list()).toEqual([])
  expect(s.g.registry.live().map(e => e.id)).toEqual(['main', 'a2'])
})

test('a failed first write does not leave a claim', async () => {
  const s = sim([agent('a1', 'builder')])
  await edit(s, 'a1', A, 'x', { fail: true })
  expect(s.g.claims.list()).toEqual([])
})

test('fails closed when the check throws, and logs it', async () => {
  const s = sim([agent('a1', 'builder')])
  s.g.io = { read: async () => { throw new Error('disk gone') }, now: () => s.clock.t, exists: async () => false }
  const r = await edit(s, 'a1', A, 'x')
  expect(r.denied).toContain('could not verify the claim')
  expect(s.events.some(e => e.type === 'error' && e.message === 'disk gone')).toBe(true)
  expect(s.g.claims.list()).toEqual([])
})

test('main conversation takes part, both ways', async () => {
  const s = sim([agent('a1', 'builder')])
  await edit(s, 'a1', A, 'sub')
  expect((await edit(s, undefined, A, 'main')).denied).toBe(undefined)
  await edit(s, undefined, B, 'main')
  expect((await edit(s, 'a1', B, 'sub')).denied).toBe(undefined)
})

test('reads and other tools take no claim', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(A, 'x')
  await read(s, 'a1', A)
  await s.g.before({ tool: 'Bash', agentId: 'a1', command: 'ls' })
  expect(s.g.claims.list()).toEqual([])
})

test('race: many agents write one file at once, exactly one holds the record every time', async () => {
  for (let round = 0; round < 40; round++) {
    const ids = Array.from({ length: 8 }, (_, i) => 'r' + i)
    const s = sim(ids.map(id => agent(id, 'builder')), { slow: true })
    const out = await Promise.all(ids.map(id => edit(s, id, A, 'by ' + id)))
    const wins = out.filter(o => o.denied === undefined).length
    expect(wins).toBe(8)
    const winner = s.g.claims.holder(X, A)?.holderId
    expect(s.g.claims.list().length).toBe(1)
    expect(ids).toContain(winner)
  }
})

test('a second writer and the holder each get one notice per file, not one per write', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  await edit(s, 'a1', A, 'one')
  const first = await edit(s, 'a2', A, 'two')
  const w = first.notices!.join('\n')
  expect(w).toContain('builder#1 also edits')
  expect(w).toContain(A)
  expect(s.g.deliver('a1').join('\n')).toContain('tester#1 is also editing')
  await read(s, 'a2', A)
  const again = await edit(s, 'a2', A, 'three')
  expect(again.notices!.join('\n')).not.toContain('also edits')
  expect(s.g.deliver('a1').join('\n')).not.toContain('is also editing')
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
})

test('an anchored Edit on a stale file passes and the writer gets a notice', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(A, 'x')
  await read(s, 'a2', A)
  await edit(s, 'a1', A, 'y')
  const r = await edit(s, 'a2', A, 'z')
  expect(r.denied).toBe(undefined)
  expect(r.notices!.join('\n')).toContain('changed since you read it (v1 -> v2')
})

test('the stale-read check still refuses a second writer whose read is old', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(A, 'x')
  await read(s, 'a2', A)
  await edit(s, 'a1', A, 'y')
  const r = await edit(s, 'a2', A, 'z', { tool: 'Write' })
  expect(r.denied).toContain('changed since you read it')
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
})
