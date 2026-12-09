import { expect, test } from 'claude-code/testing'
import { colorOf, KIND_COLORS } from '../hooks/pane'

const PANE = {
  plugin: 'loom',
  component: 'Pane',
  requestId: 'loom',
  surface: 'terminal',
  props: { title: 'loom', isFocused: false, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const row = (component: string, requestId: string, props: Record<string, unknown>) => ({ plugin: 'loom', component, requestId, surface: 'terminal', props }) as any

const openArgs: any[] = []
let extra: any[] = []
let panes: any[] = [{ id: 'loom', title: 'loom', isShown: true, isFocused: true, isPlaced: true }]

function boot($: any, on: any, opened: string[] = [], reports: any[] = []) {
  extra = []
  const files = new Map<string, string>()
  on('ui.log', () => ({ value: undefined }))
  on('session.id', () => ({ value: 'S1' }))
  on('clock.every', () => ({ value: undefined as any }))
  on('command.register', () => ({ value: { command: 'loom' } }))
  on('ui.open', (_: any, e: any) => {
    opened.push(e.id)
    openArgs.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: panes }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', (_: any, e: any) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: [{ id: 'a1', type: 'loom:feature-builder', status: 'running', cwd: '/wt/p' }, { id: 'a2', type: 'loom:tester', status: 'running', cwd: '/wt/p' }, ...extra] as any }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('fs.stat', (_: any, e: any) => (files.has(e.path) ? { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false } } : ({ deny: 'missing' } as any)))
  on('fs.read', (_: any, e: any) => ({ value: files.get(e.path) ?? '' }))
  on('agent.spawn', (_: any, e: any) => ({ agentId: e.subagentType === 'loom:tester' ? 'a2' : 'a1', model: 'haiku' }) as any)
  on('tool.call', (_: any, e: any) => {
    files.set(e.file_path, 'text')
    return { result: {} }
  })
  on('turn.complete', () => ({ text: 'ok' }))
  on('agent.report', (_: any, e: any) => {
    reports.push(e)
    return { text: e.text } as any
  })
  return files
}

const texts = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join('\n')
const spawn = ($: any, type: string, tool_use_id = 'tu-' + type) =>
  ($.agent.spawn as any)({ prompt: 'p', description: 'd', subagentType: type, background: false, fork: false, tool_use_id })

// Module state (the first-spawn flag) lasts the file: this test runs first.
test('the pane opens on the first loom spawn only, and by /loom', async ($, on) => {
  const opened: string[] = []
  boot($, on, opened)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  expect(opened).toEqual([])
  await spawn($, 'general-purpose')
  expect(opened).toEqual([])
  await spawn($, 'loom:feature-builder')
  await spawn($, 'loom:tester')
  expect(opened).toEqual(['loom'])
  const r: any = await ($.command.run as any)({ command: 'loom', args: '' })
  expect(opened).toEqual(['loom', 'loom'])
  expect(String(r.text ?? r.result?.text)).toContain('loom pane opened')
  expect(openArgs.map(a => a.focus)).toEqual([undefined, true])
})

test('/loom says the truth: opened, behind another pane, or waiting', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  const run = async () => {
    const r: any = await ($.command.run as any)({ command: 'loom', args: '' })
    return String(r.text ?? r.result?.text)
  }
  expect(await run()).toBe('loom pane opened; ctrl+x tab to use it.')
  panes = [
    { id: 'diff', title: 'Diff', isShown: true, isFocused: false, isPlaced: true },
    { id: 'loom', title: 'loom', isShown: false, isFocused: false, isPlaced: true },
  ]
  expect(await run()).toContain('opened behind Diff')
  panes = [{ id: 'loom', title: 'loom', isShown: false, isFocused: false, isPlaced: false }]
  expect(await run()).toMatch(/^loom: waiting: /)
  expect(await run()).not.toContain('opened')
  panes = [{ id: 'loom', title: 'loom', isShown: true, isFocused: true, isPlaced: true }]
})

test('tabs switch on a press, the Hive holds discussion only and Errors shows an unseen badge that clears', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder')
  await spawn($, 'loom:tester')
  const call = $.tool.call as any
  await call({ tool: 'mcp__loom__loom_post', kind: 'plan', text: 'go', agentId: 'a1' })
  await call({ tool: 'Edit', file_path: '/wt/p/a.ts', old_string: 'a', new_string: 'b', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_release', path: '/wt/p/a.ts', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_post', kind: 'finding', text: 'found the leak in parser', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_send', text: 'please retest', to: 'tester#1', agentId: 'a1' })
  await ($.turn.complete as any)({ agentId: 'a2', durationMs: 5, reason: 'error', answer: '', isAborted: false, turnId: 't1', usage: { input_tokens: 1200, output_tokens: 300 } })

  const ui = await $.ui.mount(PANE as any)
  const agents = await texts(ui)
  expect(agents).toContain('● 2 live')
  expect(agents).toContain('feature-builder#1')
  expect(agents).toContain('tester#1')
  expect(agents).toContain('conversation')
  expect(agents).toContain('please retest')
  expect((await ui.find({ type: 'Button', text: /Errors\s+\d+/ }))?.text).toBeDefined()

  await ui.press({ key: 'hive' })
  const mail = await texts(ui)
  expect(mail).toContain('found the leak in parser')
  expect(mail).not.toMatch(/claimed|released|claim/)
  expect(mail).not.toContain('a.ts')

  await ui.press({ key: 'metrics' })
  const metrics = await texts(ui)
  expect(metrics).toContain('costs are estimates')
  expect(metrics).toMatch(/Speed[\s\S]*Cost[\s\S]*Work/)
  expect(metrics).toContain('tester#1')

  expect(metrics).toContain('main')
  expect(((await ui.find({ type: 'Button', text: /Metrics/ })) as any)?.props?.hotkey).toBe('3')

  await ui.press({ key: 'errors' })
  expect(await texts(ui)).toContain('turn-error')
  await ui.press({ key: 'swarm' })
  expect(await ui.find({ type: 'Button', text: /Errors\s+\d+/ })).toBeUndefined()
  await ui.unmount()
})

test('the main chat gets one quiet line per loom spawn, in every place a spawn shows', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder', 'tu1')
  const use = { tool: 'Agent', input: { subagent_type: 'loom:feature-builder', prompt: 'x' }, tool_use_id: 'tu1', isRunning: true, isErrored: false, isInterrupted: false }
  const ui = await $.ui.mount(row('ToolUse', 'tu1', use))
  expect((await ui.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 running (see /loom)')
  await ui.unmount()
  // the Agent call has returned (isRunning false) but the agent still runs: the stub follows the registry
  const back = await $.ui.mount(row('ToolUse', 'tu1', { ...use, isRunning: false }))
  expect((await back.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 running (see /loom)')
  await back.unmount()

  const group = await $.ui.mount(row('ToolGroup', 'g1', { calls: [use, { ...use, tool_use_id: 'tu2' }], isActive: true, isExpanded: false }))
  expect((await group.find({ type: 'Text' }))?.text).toBe('loom: 2 agents running (see /loom)')
  await group.unmount()

  const note = await $.ui.mount(row('UserMessage', 'm1', { text: 'done', origin: { kind: 'task-notification' }, isExpanded: false, task: { id: 'a1', status: 'completed' } }))
  expect((await note.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 running (see /loom)')
  await note.unmount()
  await ($.agent.report as any)({ agentId: 'a1', subagentType: 'loom:feature-builder', provider: { plugin: 'loom', tier: 'user' }, status: 'completed', text: 'r' })
  const done = await $.ui.mount(row('UserMessage', 'm2', { text: 'done', origin: { kind: 'task-notification' }, isExpanded: false, task: { id: 'a1', status: 'running' } }))
  expect((await done.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 completed (see /loom)')
  await done.unmount()
  const back2 = await $.ui.mount(row('ToolUse', 'tu1', { ...use, isRunning: false }))
  expect((await back2.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 completed (see /loom)')
  await back2.unmount()
  const mixed = await $.ui.mount(row('ToolGroup', 'g2', { calls: [use, { ...use, tool_use_id: 'tu9' }], isActive: false, isExpanded: false }))
  expect((await mixed.find({ type: 'Text' }))?.text).toBe('loom: 2 agents 1 completed, 1 running (see /loom)')
  await mixed.unmount()
})

test('a group mixing loom and other agents unfolds so each keeps its own row', async ($, on) => {
  boot($, on)
  let seen: any
  on('ui.render', ($: any, e: any) => {
    seen = e.props
    const { Text } = $.ui.resolve(e)
    return Text({ children: 'engine row' })
  })
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  const mk = (t: string, id: string) => ({ tool: 'Agent', input: { subagent_type: t }, tool_use_id: id, isRunning: false, isErrored: false, isInterrupted: false })
  const g = await $.ui.mount(row('ToolGroup', 'g3', { calls: [mk('loom:tester', 'a'), mk('Explore', 'b')], isActive: false, isExpanded: false }))
  expect(seen.isExpanded).toBe(true)
  expect((await g.find({ type: 'Text' }))?.text).toBe('engine row')
  await g.unmount()
})

test('rows that are not loom spawns pass through untouched', async ($, on) => {
  boot($, on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return Text({ children: 'engine row' })
  })
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount(row('ToolUse', 'x', { tool: 'Agent', input: { subagent_type: 'Explore' }, tool_use_id: 'x', isRunning: true, isErrored: false, isInterrupted: false }))
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine row')
  await ui.unmount()
})

test('agent.report is never consumed: the main conversation still gets the result', async ($, on) => {
  const reached: any[] = []
  boot($, on, [], reached)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder')
  const r: any = await ($.agent.report as any)({ agentId: 'a1', subagentType: 'loom:feature-builder', provider: { plugin: 'loom', tier: 'user' }, status: 'completed', text: 'RESULT-TEXT' })
  expect(reached.length).toBe(1)
  expect(r.text).toBe('RESULT-TEXT')
  expect(r.consumed).toBe(undefined)
})

const protocol = JSON.stringify({ type: 'idle_notification', from: 'ok-reviewer-1' })

test('swarm: header counts, child indented under its parent, stable colours, activity and threaded conversation', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  extra = [{ id: 'a3', type: 'loom:code-reviewer', status: 'running', cwd: '/wt/p', parentId: 'a1' }]
  await spawn($, 'loom:feature-builder')
  await spawn($, 'loom:tester')
  const call = $.tool.call as any
  await call({ tool: 'mcp__loom__loom_post', kind: 'plan', text: 'add sub() to math', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_post', kind: 'reply', re: 's1-3', text: 'fine by me', agentId: 'a2' })
  await call({ tool: 'mcp__loom__loom_post', kind: 'idea', text: 'x'.repeat(300), agentId: 'a2' })
  await call({ tool: 'mcp__loom__loom_post', kind: 'reply', re: 's1-99', text: 'orphan', agentId: 'a2' }).catch(() => {})
  await call({ tool: 'Edit', file_path: '/wt/p/src/math.js', old_string: 'a', new_string: 'b', agentId: 'a1' })
  const ui = await $.ui.mount(PANE as any)
  const all = await ui.findAll({ type: 'Text' })
  const text = all.map((t: any) => t.text).join('\n')
  for (const w of ['● 3 live', '○ 0 idle', '✓ 0 done']) expect(text).toContain(w)
  expect(text).toContain('└ ')
  expect(text).toContain('Edit math.js')
  const colour = (name: string) => all.find((t: any) => String(t.text).trim() === name)?.props?.color
  expect(colour('feature-builder#1')).toBe(colorOf('feature-builder#1'))
  expect(colorOf('tester#1')).toBe(colorOf('tester#1'))
  expect(colour('feature-builder#1')).toBeDefined()
  const kinds = all.filter((t: any) => ['PLAN', 'REPLY'].includes(String(t.text).trim()))
  expect(kinds.filter((t: any) => String(t.text).trim() === 'REPLY').map((t: any) => t.props.color)).toEqual([KIND_COLORS.reply])
  expect(kinds.filter((t: any) => String(t.text).trim() === 'PLAN').every((t: any) => t.props.color === KIND_COLORS.plan)).toBe(true)
  expect(text).toMatch(/↳ #s1-4 /)
  expect(text).not.toContain('x'.repeat(200))
  await ui.press({ key: 'hive' })
  const hive = await texts(ui)
  expect(hive).toMatch(/#s1-5 [\s\S]*IDEA[\s\S]*#s1-3 [\s\S]*PLAN[\s\S]*↳ #s1-4 /)
  await ui.unmount()
})

test('reply whose parent is out of view says re #id', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder')
  const call = $.tool.call as any
  await call({ tool: 'mcp__loom__loom_post', kind: 'plan', text: 'old', agentId: 'a1' })
  for (let i = 0; i < 12; i++) await call({ tool: 'mcp__loom__loom_post', kind: 'idea', text: 'filler ' + i, agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_post', kind: 'reply', re: 's1-1', text: 'late', agentId: 'a1' })
  const ui = await $.ui.mount(PANE as any)
  expect(await texts(ui)).toContain('re #s1-1 ')
  await ui.unmount()
})

test('metrics tab has Speed, Cost and Work with the table', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:tester')
  await ($.turn.complete as any)({ agentId: 'a2', durationMs: 4000, reason: 'end_turn', answer: 'x', isAborted: false, turnId: 't9', usage: { input_tokens: 10, output_tokens: 5 } })
  const ui = await $.ui.mount(PANE as any)
  await ui.press({ key: 'metrics' })
  const m = await texts(ui)
  for (const w of ['spawn to first tool', 'turn', 'post to first reply', 'per changed file', 'cache hit', 'plan refusals', 'forks', 'DMs', '1st tool', 'tester#1']) expect(m).toContain(w)
  await ui.unmount()
})

test('protocol JSON from a loom teammate draws nothing; others, and ctrl+o, pass', async ($, on) => {
  boot($, on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return Text({ children: 'engine row' })
  })
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:code-reviewer', 'tuR')
  const msg = (text: string, from: string, isExpanded = false) => row('UserMessage', 'u' + Math.random(), { text, origin: { kind: 'unclassified' }, isExpanded, from: { name: from } })
  const hidden = await $.ui.mount(msg(protocol, 'code-reviewer'))
  expect(await hidden.find({ type: 'Text' })).toBeUndefined()
  await hidden.unmount()
  const other = await $.ui.mount(msg(protocol, 'someone-else'))
  expect((await other.find({ type: 'Text' }))?.text).toBe('engine row')
  await other.unmount()
  const open = await $.ui.mount(msg(protocol, 'code-reviewer', true))
  expect((await open.find({ type: 'Text' }))?.text).toBe('engine row')
  await open.unmount()
  const plain = await $.ui.mount(msg('hello there', 'code-reviewer'))
  expect((await plain.find({ type: 'Text' }))?.text).toBe('engine row')
  await plain.unmount()
})

test('parallel loom spawns: first call draws one summary line, the {} calls draw nothing', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder', 'p1')
  await spawn($, 'loom:tester', 'p2')
  const mk = (id: string, input: any) => row('ToolUse', id, { tool: 'Agent', input, tool_use_id: id, isRunning: true, isErrored: false, isInterrupted: false })
  const first = await $.ui.mount(mk('p1', { subagent_type: 'loom:feature-builder', prompt: 'x' }))
  expect((await first.find({ type: 'Text' }))?.text).toBe('loom: 2 agents (feature-builder#1, tester#1) running (see /loom)')
  await first.unmount()
  const rest = await $.ui.mount(mk('p2', {}))
  expect(await rest.find({ type: 'Text' })).toBeUndefined()
  await rest.unmount()
})

test('tab bar: one line, selected tab bold and inverse, others dim, Errors count red only when unseen', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:tester')
  await ($.turn.complete as any)({ agentId: 'a2', durationMs: 5, reason: 'error', answer: '', isAborted: false, turnId: 't1', usage: { input_tokens: 1, output_tokens: 1 } })
  const ui = await $.ui.mount(PANE as any)
  const label = async (n: string) => ((await ui.findAll({ type: 'Text' })) as any[]).find(t => String(t.text).trim() === n)
  const sw = await label('1 Swarm')
  expect(sw.props.inverse).toBe(true)
  expect(sw.props.bold).toBe(true)
  const hv = await label('2 Hive')
  expect(hv.props.inverse).toBeFalsy()
  expect(hv.props.dimColor).toBe(true)
  expect(((await ui.findAll({ type: 'Text' })) as any[]).some(t => t.props.color === 'red' && /^\d+$/.test(String(t.text).trim()))).toBe(true)
  expect(await texts(ui)).not.toMatch(/\[\s*\d/)
  await ui.press({ key: 'hive' })
  expect((await label('2 Hive')).props.inverse).toBe(true)
  await ui.press({ key: 'errors' })
  await ui.press({ key: 'hive' })
  expect((await label('1 Swarm')).props.inverse).toBeFalsy()
  expect(((await ui.findAll({ type: 'Text' })) as any[]).some(t => t.props.color === 'red' && /^\d+$/.test(String(t.text).trim()))).toBe(false)
  await ui.unmount()
})

test('hive: badge per kind, files relative with forward slashes, empty states', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  const ui0 = await $.ui.mount(PANE as any)
  expect(await texts(ui0)).toContain('No conversation yet.')
  await ui0.press({ key: 'hive' })
  expect(await texts(ui0)).toContain('No posts yet. Agents post a plan before their first tool.')
  await ui0.press({ key: 'errors' })
  expect(await texts(ui0)).toContain('No errors.')
  await ui0.unmount()
  await spawn($, 'loom:feature-builder')
  const call = $.tool.call as any
  const kinds = ['plan', 'idea', 'finding', 'decision', 'question']
  for (const k of kinds) await call({ tool: 'mcp__loom__loom_post', kind: k, text: 'hello ' + k, agentId: 'a1', files: ['/wt/p/src/a.ts', 'C:\\elsewhere\\x\\b.ts'] })
  await call({ tool: 'mcp__loom__loom_post', kind: 'reply', re: 's1-1', text: 'ok', agentId: 'a1' })
  const ui = await $.ui.mount(PANE as any)
  await ui.press({ key: 'hive' })
  const all = (await ui.findAll({ type: 'Text' })) as any[]
  const want: Record<string, string> = { PLAN: 'cyan', IDEA: 'blue', FINDING: 'yellow', DECISION: 'green', QUESTION: 'magenta', REPLY: 'gray' }
  for (const [k, c] of Object.entries(want)) {
    const b = all.find(t => String(t.text).trim() === k)
    expect(b?.props.color).toBe(c)
    expect(String(b.text).length).toBe(9)
  }
  const out = await texts(ui)
  expect(out).toContain('↳ files: src/a.ts, b.ts')
  expect(out).not.toContain('/wt/p')
  expect(out).not.toContain('\\')
  await ui.unmount()
})

test('feed text is cut to the pane width', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder')
  await ($.tool.call as any)({ tool: 'mcp__loom__loom_post', kind: 'idea', text: 'w'.repeat(500), agentId: 'a1' })
  const at = async (cols: number) => {
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: cols } } as any)
    await ui.press({ key: 'hive' })
    const t = (((await ui.findAll({ type: 'Text' })) as any[]).find(x => /^w+…$/.test(String(x.text))) as any).text.length
    await ui.unmount()
    return t
  }
  expect(await at(60)).toBeLessThan(await at(160))
})

test('metrics: cost-share bar scales to the biggest agent, header shows wakes', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  extra = [
    { id: 'a3', type: 'loom:code-reviewer', status: 'running', cwd: '/wt/p', cost: { usd: 0.04 } },
    { id: 'a4', type: 'loom:tester', status: 'running', cwd: '/wt/p', cost: { usd: 0.02 } },
  ]
  await spawn($, 'loom:feature-builder')
  await spawn($, 'loom:tester')
  await ($.turn.complete as any)({ agentId: 'a2', durationMs: 4000, reason: 'end_turn', answer: 'x', isAborted: false, turnId: 't9', usage: { input_tokens: 10, output_tokens: 5 } })
  const ui = await $.ui.mount(PANE as any)
  expect(await texts(ui)).toMatch(/wakes \d+/)
  await ui.press({ key: 'metrics' })
  const m = await texts(ui)
  for (const w of ['Speed', 'Cost (costs are estimates)', 'Work', 'Agents', 'cost share']) expect(m).toContain(w)
  const bars = (((await ui.findAll({ type: 'Text' })) as any[]).map(t => String(t.text)).filter(s => /^▇+$/.test(s)))
  expect(bars.map(b => b.length).sort((a, b) => b - a)).toEqual([10, 5])
  await ui.unmount()
})
