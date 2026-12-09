import { expect, test } from 'claude-code/testing'

const setup = async ($: any, on: any) => {
  on('ui.log', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined as any }))
  on('session.id', () => ({ value: 'S1' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', (_: any, e: any) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: <any>[] }))
  on('tool.offer', () => ({ isOffered: true }))
  await $.session.start({ cwd: '/wt/o', surface: 'terminal', isInteractive: true })
}
const LOOM = ['loom_post', 'loom_hive', 'loom_fork', 'loom_send', 'loom_inbox', 'loom_release'].map(t => 'mcp__loom__' + t)
const offered = async ($: any, tool: string, who: { agentId?: string; subagentType?: string } = {}, f: 'list' | 'call' = 'list') =>
  (await ($.tool.offer as any)({ tool, provider: { kind: 'builtin' }, for: f, ...who })).isOffered

test('main is not offered loom tools but keeps everything else', async ($, on) => {
  await setup($, on)
  for (const t of LOOM) expect(await offered($, t)).toBe(false)
  for (const t of ['Edit', 'Bash', 'Agent', 'mcp__other__x']) expect(await offered($, t)).toBe(true)
})

test('a loom reviewer gets read tools and loom tools, not Edit; a builder gets Edit', async ($, on) => {
  await setup($, on)
  const r = { agentId: 'r1', subagentType: 'loom:code-reviewer' }
  for (const t of ['Read', 'Grep', 'Glob', ...LOOM]) expect(await offered($, t, r)).toBe(true)
  for (const t of ['Edit', 'Write', 'Bash', 'mcp__other__x']) expect(await offered($, t, r)).toBe(false)
  expect(await offered($, 'Edit', r, 'call')).toBe(false)
  const b = { agentId: 'b1', subagentType: 'loom:bugfixer' }
  for (const t of ['Edit', 'Write', 'Bash', LOOM[0]!]) expect(await offered($, t, b)).toBe(true)
  expect(await offered($, 'WebFetch', b)).toBe(false)
})

test('a non-loom subagent gets no loom tools and everything else', async ($, on) => {
  await setup($, on)
  const o = { agentId: 'e1', subagentType: 'Explore' }
  for (const t of LOOM) expect(await offered($, t, o)).toBe(false)
  expect(await offered($, 'Edit', o)).toBe(true)
})

test('an unknown loom role and a throwing path fail open', async ($, on) => {
  await setup($, on)
  expect(await offered($, 'Edit', { agentId: 'u1', subagentType: 'loom:nope' })).toBe(true)
  expect(await offered($, 'Edit', { agentId: 'u1', subagentType: 'loom:code-reviewer', tool: undefined } as any)).toBe(false)
  expect(await offered($, undefined as any, { agentId: 'x', subagentType: 5 as any })).toBe(true)
})
