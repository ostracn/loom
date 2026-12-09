import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'loom',
  component: 'Pane',
  requestId: 'loom',
  surface: 'terminal',
  props: { title: 'loom', isFocused: false, bodyColumns: 100, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const row = (component: string, requestId: string, props: Record<string, unknown>) => ({ plugin: 'loom', component, requestId, surface: 'terminal', props }) as any

function boot($: any, on: any, opened: string[] = [], reports: any[] = []) {
  const files = new Map<string, string>()
  on('ui.log', () => ({ value: undefined }))
  on('session.id', () => ({ value: 'S1' }))
  on('clock.every', () => ({ value: undefined as any }))
  on('command.register', () => ({ value: { command: 'loom' } }))
  on('ui.open', (_: any, e: any) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', (_: any, e: any) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: [{ id: 'a1', type: 'loom:feature-builder', status: 'running', cwd: '/wt/p' }, { id: 'a2', type: 'loom:tester', status: 'running', cwd: '/wt/p' }] as any }))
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
})

test('tabs switch on a press, the Mailbox holds discussion only and Errors shows an unseen badge that clears', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder')
  await spawn($, 'loom:tester')
  const call = $.tool.call as any
  await call({ tool: 'Edit', file_path: '/wt/p/a.ts', old_string: 'a', new_string: 'b', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_release', path: '/wt/p/a.ts', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_announce', text: 'found the leak in parser', agentId: 'a1' })
  await call({ tool: 'mcp__loom__loom_send', text: 'please retest', to: 'tester#1', agentId: 'a1' })
  await ($.turn.complete as any)({ agentId: 'a2', durationMs: 5, reason: 'error', answer: '', isAborted: false, turnId: 't1', usage: { input_tokens: 1200, output_tokens: 300 } })

  const ui = await $.ui.mount(PANE as any)
  const agents = await texts(ui)
  expect(agents).toContain('feature-builder#1')
  expect(agents).toContain('tester#1')
  expect(agents).toContain('est. cost')
  expect(agents).toContain('unknown')
  expect((await ui.find({ type: 'Button', text: /Errors \(\d+\)/ }))?.text).toBeDefined()

  await ui.press({ key: 'mailbox' })
  const mail = await texts(ui)
  expect(mail).toContain('found the leak in parser')
  expect(mail).toContain('please retest')
  expect(mail).not.toMatch(/claimed|released|claim/)
  expect(mail).not.toContain('a.ts')

  await ui.press({ key: 'metrics' })
  const metrics = await texts(ui)
  expect(metrics).toContain('costs are estimates')
  expect(metrics).toContain('tester#1')

  await ui.press({ key: 'errors' })
  expect(await texts(ui)).toContain('turn-error')
  await ui.press({ key: 'agents' })
  expect(await ui.find({ type: 'Button', text: /Errors \(\d+\)/ })).toBeUndefined()
  await ui.unmount()
})

test('the main chat gets one quiet line per loom spawn, in every place a spawn shows', async ($, on) => {
  boot($, on)
  await $.session.start({ cwd: '/wt/p', surface: 'terminal', isInteractive: true })
  await spawn($, 'loom:feature-builder', 'tu1')
  const use = { tool: 'Agent', input: { subagent_type: 'loom:feature-builder', prompt: 'x' }, tool_use_id: 'tu1', isRunning: true, isErrored: false, isInterrupted: false }
  const ui = await $.ui.mount(row('ToolUse', 'tu1', use))
  expect((await ui.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 started (see /loom)')
  await ui.unmount()

  const group = await $.ui.mount(row('ToolGroup', 'g1', { calls: [use, { ...use, tool_use_id: 'tu2' }], isActive: true, isExpanded: false }))
  expect((await group.find({ type: 'Text' }))?.text).toBe('loom: 2 agents started (see /loom)')
  await group.unmount()

  const note = await $.ui.mount(row('UserMessage', 'm1', { text: 'done', origin: { kind: 'task-notification' }, isExpanded: false, task: { id: 'a1', status: 'completed' } }))
  expect((await note.find({ type: 'Text' }))?.text).toBe('loom: feature-builder#1 completed (see /loom)')
  await note.unmount()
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
