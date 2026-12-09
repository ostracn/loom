import { expect, test } from 'claude-code/testing'
import { agent, call, edit, f, read, sim, X, Y } from './helpers'

const A = f(X, 'src/a.ts')

test('successful edits bump the version, failed ones do not', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(A, 'l1')
  await read(s, 'a1', A)
  const k = X + '\0' + A
  expect(s.g.versions.version(k)).toBe(1)
  await edit(s, 'a1', A, 'l1\nl2')
  expect(s.g.versions.version(k)).toBe(2)
  await edit(s, 'a1', A, 'nope', { fail: true })
  expect(s.g.versions.version(k)).toBe(2)
  await edit(s, 'a1', A, 'l1\nl2\nl3')
  expect(s.g.versions.version(k)).toBe(3)
})

test('a read records the version the agent saw', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(A, 'x')
  await read(s, 'a1', A)
  expect(s.g.versions.lastSeen('a1', X + '\0' + A)).toBe(1)
})

test('a failed read records nothing', async () => {
  const s = sim([agent('a1', 'builder')])
  await call(s, { tool: 'Read', agentId: 'a1', file_path: A }, () => ({ isError: true }))
  expect(s.g.versions.lastSeen('a1', X + '\0' + A)).toBe(undefined)
})

test('stale edit is denied with the diff, re-read lets it through', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(A, 'one\ntwo\nthree')
  await read(s, 'a1', A)
  await read(s, 'a2', A)
  await edit(s, 'a1', A, 'one\nTWO\nthree')
  s.g.release('a1', A)
  const r = await edit(s, 'a2', A, 'mine', { tool: 'Write' })
  expect(r.denied).toContain('v1')
  expect(r.denied).toContain('v2')
  expect(r.denied).toContain('-two')
  expect(r.denied).toContain('+TWO')
  expect(r.denied).toContain('Read the file again')
  expect(s.fs.get(A)).toBe('one\nTWO\nthree')
  expect(s.g.claims.list()).toEqual([])
  await read(s, 'a2', A)
  expect((await edit(s, 'a2', A, 'mine', { tool: 'Write' })).denied).toBe(undefined)
})

test('a hand edit is an outside version and makes the reader stale', async () => {
  const s = sim([agent('a1', 'builder')])
  s.fs.set(A, 'v1')
  await read(s, 'a1', A)
  s.fs.set(A, 'by hand')
  const r = await edit(s, 'a1', A, 'agent', { tool: 'Write' })
  expect(r.denied).toContain('outside')
  expect(r.denied).toContain('+by hand')
  expect(s.events.some(e => e.type === 'outside-change')).toBe(true)
  await read(s, 'a1', A)
  expect((await edit(s, 'a1', A, 'agent')).denied).toBe(undefined)
})

test('a change made through Bash is caught the same way', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester')])
  s.fs.set(A, 'a\nb')
  await read(s, 'a2', A)
  await call(s, { tool: 'Bash', agentId: 'a1', command: "sed -i s/b/c/ src/a.ts" }, () => {
    s.fs.set(A, 'a\nc')
    return {}
  })
  const r = await edit(s, 'a2', A, 'x', { tool: 'Write' })
  expect(r.denied).toContain('-b')
  expect(r.denied).toContain('+c')
})

test('an agent that never read the file is not called stale', async () => {
  const s = sim([agent('a1', 'builder')])
  expect((await edit(s, 'a1', A, 'new file')).denied).toBe(undefined)
  expect(s.g.versions.version(X + '\0' + A)).toBe(1)
})

test('notices reach worktree peers only, as one batched diff', async () => {
  const s = sim([agent('a1', 'builder'), agent('a2', 'tester'), agent('a3', 'tester', Y)])
  s.fs.set(A, 'one')
  await read(s, 'a2', A)
  await edit(s, 'a1', A, 'two')
  await edit(s, 'a1', A, 'three')
  expect(s.g.deliver('a3')).toEqual([])
  expect(s.g.deliver('a1')).toEqual([])
  const n = s.g.deliver('a2')
  const text = n.join('\n')
  expect(text).toContain('claimed')
  const change = n.filter(x => x.includes('is now v3'))
  expect(change.length).toBe(1)
  expect(change[0]).toContain('builder#1')
  expect(change[0]).toContain('-one')
  expect(change[0]).toContain('+three')
  expect(s.g.deliver('a2')).toEqual([])
})

test('the main conversation gets notices when it shares the worktree', async () => {
  const s = sim([agent('a1', 'builder')])
  await edit(s, 'a1', A, 'x')
  expect(s.g.deliver(undefined).join('\n')).toContain('builder#1')
})
