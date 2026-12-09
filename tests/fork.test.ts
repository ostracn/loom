import { expect, test } from 'claude-code/testing'
import { DIGEST_MARK } from '../hooks/hive'
import { isTeammateRefusal } from '../hooks/register'

test('isTeammateRefusal reads a thrown message and a deny string alike, and nothing else', () => {
  expect(isTeammateRefusal(new Error('a teammate cannot spawn teammates').message)).toBe(true)
  expect(isTeammateRefusal('Teammates cannot fork')).toBe(true)
  for (const r of ['nesting depth exceeded', 'the host answered nothing', '']) expect(isTeammateRefusal(r)).toBe(false)
})

function boot($: any, on: any, extra: { spawns?: any[]; writes?: Map<string, string>; deny?: string; spawn?: (e: any) => any } = {}) {
  const spawns = extra.spawns ?? []
  on('ui.log', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined as any }))
  on('session.id', () => ({ value: 'SF' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', (_: any, e: any) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: <any>[{ id: 'p1', type: 'loom:feature-builder', status: 'running', cwd: '/wt/f' }] }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('fs.stat', (_: any, e: any) => ({ deny: 'missing' }) as any)
  on('fs.read', () => ({ deny: 'missing' }) as any)
  on('fs.write', (_: any, e: any) => {
    extra.writes?.set(e.path, String(e.text))
    return { value: undefined } as any
  })
  on('agent.spawn', (_: any, e: any) => {
    spawns.push(e)
    if (extra.spawn) return extra.spawn(e)
    if (extra.deny) return { deny: extra.deny }
    return { model: 'haiku', agentId: 'child' + spawns.length }
  })
  return spawns
}
const call = ($: any, c: any) => ($.tool.call as any)(c)
const txt = (r: any) => String(r.deny ?? r.result ?? r.text)

test('a loom agent forks a role: the child runs under it with the rules and the digest', async ($, on) => {
  const spawns = boot($, on)
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  await call($, { tool: 'mcp__loom__loom_post', kind: 'decision', text: 'FORKTEST use esm', agentId: undefined })
  const r = await call($, { tool: 'mcp__loom__loom_fork', task: 'find every caller of parse()', role: 'code-searcher', agentId: 'p1' })
  expect(r.deny).toBe(undefined)
  expect(txt(r)).toContain('Forked')
  expect(txt(r)).toContain('feature-builder#1')
  expect(spawns.length).toBe(1)
  expect(spawns[0].parentAgentId).toBe('p1')
  expect(spawns[0].subagent_type ?? spawns[0].subagentType).toBe('loom:code-searcher')
  expect(spawns[0].prompt).toContain('find every caller of parse()')
  expect(spawns[0].prompt).toContain('Loom rules')
  expect(spawns[0].prompt).toContain('FORKTEST use esm')
})

test('a fork without a role copies the caller; it gets the digest, not a second rules block, and is a loom agent', async ($, on) => {
  const spawns = boot($, on)
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  await call($, { tool: 'mcp__loom__loom_post', kind: 'plan', text: 'go', agentId: 'p1' })
  const r = await call($, { tool: 'mcp__loom__loom_fork', task: 'try the other fix', agentId: 'p1' })
  expect(txt(r)).toContain('Forked')
  expect(spawns[0].subagent_type ?? spawns[0].subagentType).toBe('fork')
  expect(spawns[0].parentAgentId).toBe('p1')
  expect(spawns[0].prompt).toContain(DIGEST_MARK)
  expect(spawns[0].prompt).not.toContain('Loom rules')
})

test('a fork past the depth limit returns the host refusal and starts nothing', async ($, on) => {
  const spawns = boot($, on, { deny: 'maximum agent nesting depth (2) reached' })
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  const r = await call($, { tool: 'mcp__loom__loom_fork', task: 'deeper', role: 'code-searcher', agentId: 'p1' })
  expect(String(r.deny)).toContain('maximum agent nesting depth (2) reached')
  expect(spawns.length).toBe(1)
  expect(String(r.deny)).not.toContain('retry without a parent')
  const none = await call($, { tool: 'mcp__loom__loom_inbox', agentId: 'p1' })
  expect(txt(none)).toContain('No new messages')
})

test('fork input is checked: a task is required and a role is a plain name', async ($, on) => {
  const spawns = boot($, on)
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  expect(String((await call($, { tool: 'mcp__loom__loom_fork', task: '  ', agentId: 'p1' })).deny)).toContain('task is required')
  expect(String((await call($, { tool: 'mcp__loom__loom_fork', task: 'x', role: '../evil', agentId: 'p1' })).deny)).toContain('unknown role')
  expect(spawns.length).toBe(0)
})

test('digest at spawn: a loom role prompt holds the hive decision, a general agent prompt is untouched', async ($, on) => {
  const spawns = boot($, on)
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  await call($, { tool: 'mcp__loom__loom_post', kind: 'decision', text: 'SPAWNTEST keep the API stable', agentId: undefined })
  await $.agent.spawn({ prompt: 'do it', subagentType: 'loom:tester' } as any)
  await $.agent.spawn({ prompt: 'do it', subagentType: 'general-purpose' } as any)
  expect(spawns[0].prompt).toContain('SPAWNTEST keep the API stable')
  expect(spawns[0].prompt).toContain('Loom rules')
  expect(spawns[1].prompt).toBe('do it')
})

test('spawn hook auto-plans a loom agent once, not a resume or a general agent; the first tool is not refused', async ($, on) => {
  boot($, on, { spawn: () => ({ agentId: 'n1', model: 'm' }) })
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  await $.agent.spawn({ prompt: 'Fix src/a.ts', description: 'fix a', subagentType: 'loom:builder' } as any)
  await $.agent.spawn({ prompt: 'Fix src/b.ts', subagentType: 'loom:builder', resume: true } as any)
  const hive = txt(await call($, { tool: 'mcp__loom__loom_hive', agentId: 'p1' }))
  expect(hive.match(/fix a: Fix src\/a\.ts/g)?.length).toBe(1)
  expect(hive).not.toContain('src/b.ts')
  expect((await call($, { tool: 'Grep', agentId: 'n1' })).deny).toBe(undefined)
})

test('a fork child auto-plans once and its first tool is not refused', async ($, on) => {
  const spawns = boot($, on, { spawn: () => ({ model: 'm', agentId: 'k1' }) })
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  await call($, { tool: 'mcp__loom__loom_post', kind: 'plan', text: 'parent plan', agentId: 'p1' })
  await call($, { tool: 'mcp__loom__loom_fork', task: 'check docs/a.md', role: 'tester', agentId: 'p1' })
  const hive = txt(await call($, { tool: 'mcp__loom__loom_hive', agentId: 'p1' }))
  expect(hive.match(/check docs\/a\.md/g)?.length).toBe(1)
  expect(spawns.length).toBe(1)
  expect((await call($, { tool: 'Grep', agentId: 'k1' })).deny).toBe(undefined)
})

test('plan refusal then allowed, through the real tool.call path; loom_hive reads by file', async ($, on) => {
  const writes = new Map<string, string>()
  boot($, on, { writes })
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  const refused = await call($, { tool: 'Grep', agentId: 'p1' })
  expect(String(refused.deny)).toContain('post your plan first')
  expect((await call($, { tool: 'mcp__loom__loom_hive', agentId: 'p1' })).deny).toBe(undefined)
  const plan = await call($, { tool: 'mcp__loom__loom_post', kind: 'plan', text: 'add sub()', files: ['src/math.js'], agentId: 'p1' })
  expect(txt(plan)).toContain('Posted #')
  expect((await call($, { tool: 'Grep', agentId: 'p1' })).deny).toBe(undefined)
  await call($, { tool: 'mcp__loom__loom_post', kind: 'finding', text: 'unrelated', files: ['src/io.js'], agentId: 'p1' })
  const hit = txt(await call($, { tool: 'mcp__loom__loom_hive', file: 'src/math.js', agentId: 'p1' }))
  expect(hit).toContain('add sub()')
  expect(hit).not.toContain('unrelated')
  expect(txt(await call($, { tool: 'mcp__loom__loom_hive', query: 'zzz-nothing', agentId: 'p1' }))).toContain('No matching hive entries')
  const bad = await call($, { tool: 'mcp__loom__loom_post', kind: 'reply', text: 'x', agentId: 'p1' })
  expect(String(bad.deny)).toContain('needs re')
  const saved = [...writes.entries()].find(([k]) => /wt.f.\.loom.hive.[^/]+\.jsonl$/.test(k))
  expect(saved).toBeDefined()
  expect(saved![1]).toContain('add sub()')
})

function bootRetry($: any, on: any, first: 'throw' | 'deny' | 'both') {
  const spawns: any[] = []
  boot($, on, { spawns, spawn: (e: any) => {
    if (e.parentAgentId) {
      if (first === 'throw') throw new Error('boom')
      return { deny: 'teammates cannot fork' } as any
    }
    return first === 'both' ? ({ deny: 'top level refused' } as any) : ({ model: 'haiku', agentId: 'host1' } as any)
  } })
  return spawns
}

test('a thrown spawn that is not the teammate refusal is denied without a retry', async ($, on) => {
  const spawns = bootRetry($, on, 'throw')
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  const r = await call($, { tool: 'mcp__loom__loom_fork', task: 'try it', agentId: 'p1' })
  expect(String(r.deny)).toContain('could not fork')
  expect(String(r.deny)).not.toContain('retry without a parent')
  expect(spawns.length).toBe(1)
})

for (const mode of ['deny'] as const) {
  test('a teammate fork refused (' + mode + ') is retried at top level and recorded under the caller', async ($, on) => {
    const spawns = bootRetry($, on, mode)
    await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
    const r = await call($, { tool: 'mcp__loom__loom_fork', task: 'try it', agentId: 'p1' })
    expect(r.deny).toBe(undefined)
    expect(spawns.length).toBe(2)
    expect(spawns[0].parentAgentId).toBe('p1')
    expect(spawns[1].parentAgentId).toBe(undefined)
    expect(spawns[1].subagent_type ?? spawns[1].subagentType).toBe('loom:feature-builder')
    expect(spawns[1].prompt).toContain('Loom rules')
    expect(txt(r)).toContain('report goes to main')
    expect(txt(r)).toContain('feature-builder#1')
  })
}

test('a fork refused both ways denies with both reasons', async ($, on) => {
  bootRetry($, on, 'both')
  await $.session.start({ cwd: '/wt/f', surface: 'terminal', isInteractive: true })
  const r = await call($, { tool: 'mcp__loom__loom_fork', task: 'try it', agentId: 'p1' })
  expect(String(r.deny)).toContain('teammates cannot fork')
  expect(String(r.deny)).toContain('top level refused')
})
