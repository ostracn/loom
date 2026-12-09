import { expect, test } from 'claude-code/testing'
import { agent, edit, f, read, sim, X, Y } from './helpers'

const B = f(Y, 'src/b.ts')

test('idle release of a cross-worktree claim notifies the file\'s worktree only', async () => {
  const s = sim([agent('a1', 'builder', X), agent('a2', 'tester', X), agent('b1', 'tester', Y)])
  await edit(s, 'a1', B, 'one')
  s.g.deliver('a2')
  s.g.deliver('b1')
  s.clock.t += s.g.idleMs + 1
  expect(s.g.expireIdle()).toBe(1)
  expect(s.g.deliver('b1').join('\n')).toContain('released (idle)')
  expect(s.g.deliver('a2')).toEqual([])
})

test('the writer\'s own worktree peers get no notice about a file in another worktree', async () => {
  const s = sim([agent('a1', 'builder', X), agent('a2', 'tester', X), agent('b1', 'tester', Y)])
  await edit(s, 'a1', B, 'one')
  expect(s.g.deliver('a2')).toEqual([])
  expect(s.g.deliver('b1').join('\n')).toContain(B)
  s.g.release('a1', B)
  expect(s.g.deliver('a2')).toEqual([])
  expect(s.g.deliver('b1').join('\n')).toContain('released')
})

test('stale-edit check works on a cross-worktree file, with a relative path', async () => {
  const s = sim([agent('a1', 'builder', X), agent('b1', 'tester', Y)])
  s.fs.set(B, 'one')
  await read(s, 'a1', '../y/src/b.ts')
  await edit(s, 'b1', B, 'two')
  s.g.release('b1', B)
  const r = await edit(s, 'a1', '../y/src/b.ts', 'three', { tool: 'Write' })
  expect(r.denied).toContain('changed since you read it')
  expect(s.g.claims.holder(Y, B)).toBeUndefined()
})
