import { expect, test } from 'claude-code/testing'
import { Unversioned } from '../hooks/gate'
import { agent, call, edit, f, read, sim, X, Y } from './helpers'

const A = f(X, 'src/a.ts')

test('a write in flight is never taken for an outside change', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(A, 'one')
  await read(s, 'a1', A)
  const e = { tool: 'Edit', agentId: 'a1', file_path: A }
  const v = await s.g.before(e)
  s.fs.set(A, 'two')
  const other = await s.g.before({ tool: 'Edit', agentId: 'a2', file_path: A })
  expect('deny' in other).toBe(false)
  await s.g.after(e, 'pending' in v ? v.pending : undefined, {})
  expect(s.events.some(x => x.type === 'outside-change')).toBe(false)
  expect(s.g.versions.version(X + '\0' + A)).toBe(2)
  const rows = s.g.versions.rows()
  expect(rows[0]!.lastWriter).toBe('builder#1')
  expect(s.g.deliver('a2').join('\n')).toContain('is now v2')
})

test('a read while another agent writes records the version without reading the half-done file', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(A, 'one')
  await read(s, 'a1', A)
  const e = { tool: 'Edit', agentId: 'a1', file_path: A }
  const v = await s.g.before(e)
  s.fs.set(A, 'two')
  await read(s, 'a2', A)
  await s.g.after(e, 'pending' in v ? v.pending : undefined, {})
  expect(s.events.some(x => x.type === 'outside-change')).toBe(false)
  expect(s.g.versions.version(X + '\0' + A)).toBe(2)
  s.g.release('a1', A)
  expect((await edit(s, 'a2', A, 'three', { tool: 'Write' })).denied).toContain('changed since you read it')
})

test('the claim is taken before the file is read', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  const order: string[] = []
  const read0 = s.g.io.read
  s.g.io = { ...s.g.io, read: async p => (order.push('read:' + (s.g.claims.holder(X, A)?.holderId ?? 'none')), read0(p)) }
  await edit(s, 'a1', A, 'x')
  expect(order[0]).toBe('read:a1')
})

test('a real hand edit is still an outside change', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(A, 'one')
  await read(s, 'a1', A)
  s.fs.set(A, 'hand')
  await edit(s, 'a1', A, 'agent')
  expect(s.events.filter(x => x.type === 'outside-change').length).toBe(1)
})

test('a session or agent in a subfolder shares the worktree root', async () => {
  const s = sim([], { git: [X] })
  await s.g.setMain(X + '/src/deep')
  await s.g.syncAgents([
    { id: 'a1', type: 'loom:builder', status: 'running', cwd: X + '/pkg/one' },
    { id: 'a2', type: 'loom:tester', status: 'running', cwd: X },
  ])
  expect(s.g.registry.get(undefined).worktree).toBe(X)
  expect(s.g.registry.get('a1').worktree).toBe(X)
  expect((await edit(s, 'a1', A, 'x')).denied).toBe(undefined)
  const second = await edit(s, 'a2', A, 'y')
  expect(second.denied).toBe(undefined)
  expect(second.notices?.join('\n')).toContain('claimed')
  expect((await edit(s, undefined, A, 'z')).denied).toBe(undefined)
  expect(s.g.claims.list()[0]!.worktree).toBe(X)
})

test('relative paths resolve against the caller cwd, not the root', async () => {
  const s = sim([], { git: [X] })
  await s.g.syncAgents([{ id: 'a1', type: 'loom:builder', status: 'running', cwd: X + '/src' }])
  await edit(s, 'a1', 'a.ts', 'x')
  expect(s.g.claims.holder(X, A)?.holderId).toBe('a1')
  expect(s.g.release('a1', 'a.ts').ok).toBe(true)
})

test('outside git the cwd is the worktree, and roots are cached per cwd', async () => {
  const s = sim([], { git: [] })
  let calls = 0
  const e0 = s.g.io.exists
  s.g.io = { ...s.g.io, exists: p => (calls++, e0(p)) }
  expect(await s.g.roots.root('/scratch/a')).toBe('/scratch/a')
  const n = calls
  expect(await s.g.roots.root('/scratch/a')).toBe('/scratch/a')
  expect(calls).toBe(n)
})

test('a .git file (linked worktree) marks the root too, and the nearest one wins', async () => {
  const s = sim([], { git: ['/wt/x', '/wt/x/vendor/lib'] })
  expect(await s.g.roots.root('/wt/x/src')).toBe('/wt/x')
  expect(await s.g.roots.root('/wt/x/vendor/lib/src')).toBe('/wt/x/vendor/lib')
  expect(await s.g.roots.root('C:\\wt\\x\\src')).toBe('c:/wt/x/src')
})

test('a file over the read limit is edited unversioned, claims still apply', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  const big = f(X, 'big.bin')
  s.g.io = { ...s.g.io, read: async p => { if (p === big) throw new Unversioned('file is 5000000 bytes, over the 4 MiB read limit'); return s.fs.get(p) ?? null } }
  expect((await edit(s, 'a1', big, 'x')).denied).toBe(undefined)
  expect(s.events.some(x => x.type === 'unversioned' && x.path === big)).toBe(true)
  expect(s.g.claims.holder(X, big)?.holderId).toBe('a1')
  const second = await edit(s, 'a2', big, 'y')
  expect(second.denied).toBe(undefined)
  expect(second.notices?.join('\n')).toContain('too large to version')
  expect(s.events.some(x => x.type === 'error')).toBe(false)
  expect((await read(s, 'a2', big)).denied).toBe(undefined)
  expect(s.events.some(x => x.type === 'error')).toBe(false)
})

test('a failed edit of an unversioned file leaves no claim', async () => {
  const s = sim([agent('a1', 'builder')])
  const big = f(X, 'big.bin')
  s.g.io = { ...s.g.io, read: async () => { throw new Unversioned('big') } }
  await edit(s, 'a1', big, 'x', { fail: true })
  expect(s.g.claims.list()).toEqual([])
})

test('a claim is keyed by the worktree that holds the file, not the editing agent cwd', async () => {
  const s = sim([agent('a1', 'builder', X), agent('a2', 'tester', Y)])
  const B = f(Y, 'src/b.ts')
  s.fs.set(B, 'one')
  expect((await edit(s, 'a1', B, 'two')).denied).toBe(undefined)
  expect((await edit(s, 'a2', B, 'three')).denied).toBe(undefined)
  expect(s.events.find(x => x.type === 'claim').worktree).toBe(Y)
})

test('a report followed by the last turn rewrites the agent record with the turn counted', async () => {
  const s = sim([agent('a1', 'builder')])
  s.g.tel.report('a1', 'completed')
  s.g.tel.turn({ agentId: 'a1', durationMs: 10, reason: 'answer', usage: { input_tokens: 3, output_tokens: 4 } })
  expect(s.g.tel.metrics.agents.get('a1')!.turns).toBe(1)
})
