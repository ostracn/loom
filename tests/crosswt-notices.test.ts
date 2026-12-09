import { expect, test } from 'claude-code/testing'
import { agent, edit, sim } from './helpers'

const setup = (mainB = '/m') => {
  const fs = new Map<string, string>([
    ['/m/a/.git', 'gitdir: /m/.git/worktrees/a'],
    ['/m/b/.git', 'gitdir: ' + mainB + '/.git/worktrees/b'],
  ])
  return sim([agent('a1', 'builder', '/m/a'), agent('b1', 'builder', '/m/b')], { git: ['/m/a', '/m/b'], fs })
}

test('same path in two worktrees of one repo: both notified once', async () => {
  const s2 = setup()
  await edit(s2, 'a1', '/m/a/src/a.js', '1')
  const r = await edit(s2, 'b1', '/m/b/src/a.js', '2')
  expect(r.notices!.join('\n')).toContain('builder#1')
  expect(r.notices!.join('\n')).toContain('also edits src/a.js in worktree a')
  await edit(s2, 'b1', '/m/b/src/a.js', '3')
  expect(s2.g.deliver('a1').join('\n')).toContain('builder#2 edited src/a.js in worktree b')
  await edit(s2, 'b1', '/m/b/src/a.js', '4')
  expect(s2.g.deliver('a1').filter(n => n.includes('merging'))).toEqual([])
})

test('different repos with the same relative path: no notice', async () => {
  const s = setup('/other')
  await edit(s, 'a1', '/m/a/src/a.js', '1')
  const r = await edit(s, 'b1', '/m/b/src/a.js', '2')
  expect(r.notices!.join('\n')).not.toContain('merging')
  expect(s.g.deliver('a1').join('\n')).not.toContain('merging')
})
