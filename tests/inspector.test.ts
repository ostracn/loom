import { expect, test } from 'claude-code/testing'
import { agent, edit, f, sim, X, Y } from './helpers'

const B = f(Y, 'src/b.ts')

test('a claim taken on a file in another worktree can be released by its holder, by absolute and relative path', async () => {
  for (const raw of [B, '../y/src/b.ts']) {
    const s = sim([agent('a1', 'builder', X), agent('b1', 'tester', Y)])
    expect((await edit(s, 'a1', B, 'one')).denied).toBeUndefined()
    expect(s.g.claims.holder(Y, B)?.holderId).toBe('a1')
    const r = s.g.release('a1', raw)
    expect(r.ok).toBe(true)
    expect(s.g.claims.holder(Y, B)).toBeUndefined()
    expect((await edit(s, 'b1', B, 'two')).denied).toBeUndefined()
  }
})

test('claim, change and release notices for a cross-worktree file reach the agents in the file\'s worktree', async () => {
  const s = sim([agent('a1', 'builder', X), agent('b1', 'tester', Y)])
  await edit(s, 'a1', B, 'one')
  expect(s.g.deliver('b1').join('\n')).toContain(`claimed ${B}`)
  s.g.agentEnded('a1')
  expect(s.events.filter(e => e.type === 'release').map(e => e.worktree)).toEqual([Y])
  expect(s.g.deliver('b1').join('\n')).toContain(`released (agent ended) ${B}`)
})
