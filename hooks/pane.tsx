import type { Register } from 'claude-code'
import { gate } from './state'
import { MAIN } from './registry'
import { fault } from './fault'

const PANE = 'loom'
const TAB = { plugin: 'loom', key: 'tab' } as const
const TICK = { plugin: 'loom', key: 'tick' } as const
const TABS = ['agents', 'mailbox', 'metrics', 'errors'] as const
type Tab = (typeof TABS)[number]
const SHOWN = 50
const REDRAW_MS = 250 // at most 4 redraws a second

let opened = false
let dirty = true
let lastSig = ''
const spawnTool = new Map<string, string>() // tool_use_id of a loom Agent call -> agentId

export const isLoomType = (t: unknown) => typeof t === 'string' && t.startsWith('loom:')
const nameOf = (agentId: string | undefined, fallback: string) => gate.registry.all().find(e => e.id === agentId)?.instance ?? fallback
const stub = (name: string, what: string) => `loom: ${name} ${what} (see /loom)`
// The label comes from loom's registry, never from the Agent call's return (a background spawn returns at once).
const statusOf = (agentId: string | undefined): string => {
  const e = gate.registry.all().find(x => x.id === agentId && x.id !== MAIN)
  if (!e || e.isLive) return 'running'
  return e.status === 'killed' ? 'stopped' : e.status
}
const isLoomCall = (c: any) => c.tool === 'Agent' && isLoomType(c.input?.subagent_type)
const tickSub = ($: any) => $.state.get(TICK) // subscribes a drawing to every bump

const tok = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n))
const cost = (usd: number | undefined, unknown: boolean) => (unknown || usd === undefined ? 'unknown' : '~$' + usd.toFixed(4))
const dur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return s >= 60 ? Math.floor(s / 60) + 'm' + String(s % 60).padStart(2, '0') + 's' : s + 's'
}
const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p
const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '~' : s.padEnd(n))

// Everything the drawing shows, as one string: a change in it is a reason to redraw.
function signature(): string {
  const m = gate.tel.metrics
  let n = 0
  for (const a of m.agents.values()) n += a.turns + a.steps + a.input + a.output + Object.values(a.toolCalls).reduce((x, y) => x + y, 0)
  return [n, gate.tel.errors.total, gate.tel.errors.unseen, gate.mailbox.messages.length, gate.claims.list().length, gate.registry.all().map(e => e.id + e.status + e.isLive).join()].join('|')
}

export async function select($: any, tab: Tab) {
  if (tab === 'errors') gate.tel.errors.markSeen()
  await $.state.set(TAB, tab)
}

async function bump($: any) {
  const sig = signature()
  if (!dirty && sig === lastSig) return
  dirty = false
  lastSig = sig
  const { value = 0 } = await $.state.get(TICK)
  await $.state.set(TICK, value + 1)
}

function open($: any, focus = false) {
  return $.ui.open({ id: PANE, title: 'loom', ...(focus ? { focus: true as const } : {}) })
}

export function agentsView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const now = Date.now()
  const rows = gate.registry.all().filter(e => e.id !== MAIN)
  if (!rows.length) return <Text dimColor>No loom agents yet.</Text>
  const held = new Map<string, number>()
  for (const c of gate.claims.list()) held.set(c.holderId, (held.get(c.holderId) ?? 0) + 1)
  return (
    <Box flexDirection="column">
      <Text bold>{pad('instance', 20)}{pad('role', 16)}{pad('worktree', 14)}{pad('status', 10)}{pad('turns', 6)}{pad('tokens', 8)}{pad('est. cost', 11)}{pad('claims', 7)}elapsed</Text>
      {rows.map(e => {
        const a = gate.tel.metrics.agents.get(e.id)
        const end = a?.endedAt ?? (e.isLive ? now : undefined)
        return (
          <Text dimColor={!e.isLive}>
            {pad(e.instance, 20)}{pad(e.role, 16)}{pad(base(e.worktree), 14)}{pad(e.status, 10)}{pad(String(a?.turns ?? 0), 6)}{pad(a ? tok(a.input + a.output) : 'unknown', 8)}{pad(a ? cost(a.costUsd, a.costUnknown) : 'unknown', 11)}{pad(String(held.get(e.id) ?? 0), 7)}{end === undefined ? 'unknown' : dur(end - e.startTime)}
          </Text>
        )
      })}
    </Box>
  )
}

// Announcements and direct or role-addressed messages only: gate.mailbox holds nothing else (claim, release and change notices never enter it).
export function mailboxView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const ms = [...gate.mailbox.messages].reverse().slice(0, SHOWN)
  if (!ms.length) return <Text dimColor>No messages yet.</Text>
  return (
    <Box flexDirection="column">
      {ms.map(m => (
        <Text>
          {m.kind === 'announce' ? 'announce' : 'direct  '} {m.from}
          {m.kind === 'direct' ? ' -> ' + (m.to.map(id => nameOf(id, id)).join(', ') || 'nobody') : ''}: {m.text}
        </Text>
      ))}
    </Box>
  )
}

export function metricsView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const t = gate.tel.metrics.totals(Date.now())
  const per = [...gate.tel.metrics.agents.values()]
  return (
    <Box flexDirection="column">
      <Text bold>Session (costs are estimates)</Text>
      <Text>subagents {t.agents}, peak concurrent {t.peakConcurrent}, wall {dur(t.wallMs)}</Text>
      <Text>turns {t.turns}, steps {t.steps}, tool calls {t.toolCalls} ({t.toolErrors} errors)</Text>
      <Text>tokens in {tok(t.input)} out {tok(t.output)}, cache read {tok(t.cacheRead)} write {tok(t.cacheWrite)}</Text>
      <Text>subagents cost {cost(t.costUsd, t.costUnknown)}, main cost {cost(t.mainCostUsd, t.mainCostUnknown)}</Text>
      <Text>claims {t.claims}, denied {t.deniedClaim + t.deniedStale}, messages sent {t.sent}</Text>
      <Text bold>{pad('instance', 20)}{pad('turns', 6)}{pad('in', 8)}{pad('out', 8)}{pad('tools', 7)}{pad('denied', 7)}{pad('mean turn', 10)}est. cost</Text>
      {per.map(a => (
        <Text>
          {pad(a.instance, 20)}{pad(String(a.turns), 6)}{pad(tok(a.input), 8)}{pad(tok(a.output), 8)}{pad(String(Object.values(a.toolCalls).reduce((x, y) => x + y, 0)), 7)}{pad(String(a.deniedClaim + a.deniedStale), 7)}{pad(dur(gate.tel.metrics.turnMeanMs(a)), 10)}{cost(a.costUsd, a.costUnknown)}
        </Text>
      ))}
    </Box>
  )
}

export function errorsView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const es = gate.tel.errors.recent().slice(0, SHOWN)
  if (!es.length) return <Text dimColor>No errors.</Text>
  return (
    <Box flexDirection="column">
      {es.map(r => (
        <Text>
          {new Date(r.at).toISOString().slice(11, 19)} {r.kind}
          {r.instance ? ' ' + r.instance : ''}: {r.message}
        </Text>
      ))}
    </Box>
  )
}

const VIEWS = { agents: agentsView, mailbox: mailboxView, metrics: metricsView, errors: errorsView }
const LABEL = { agents: 'Agents', mailbox: 'Mailbox', metrics: 'Metrics', errors: 'Errors' }

// Called from register.ts's session.start: a second session.start hook without a matcher is refused.
export async function paneStart($: any): Promise<void> {
  try {
    await $.command.register({ name: 'loom', description: 'Show the loom pane: agents, mailbox, metrics, errors' })
    $.clock.every(REDRAW_MS, () => void bump($).catch(err => fault('pane.bump', err)))
  } catch (err) {
    fault('pane.session.start', err)
  }
}

// Called from register.ts's agent.spawn: the pane opens once, at the first loom spawn; /loom opens it again at any time.
export function paneSpawn($: any, e: any, agentId: string): void {
  if (!isLoomType(e.subagentType)) return
  if (e.tool_use_id) spawnTool.set(e.tool_use_id, agentId)
  if (opened) return
  opened = true
  try {
    void Promise.resolve(open($)).catch(err => fault('pane.open', err))
  } catch (err) {
    fault('pane.open', err)
  }
}

export const register: Register = on => {
  gate.bus.on(() => {
    dirty = true
  })

  on('command.run', { command: 'loom' } as any, async ($: any) => {
    opened = true
    const r: any = await open($, true)
    let pane: any
    try {
      pane = (await $.ui.panes()).find((p: any) => p.id === PANE)
    } catch {}
    if (!pane?.isPlaced) return { text: 'loom: waiting: ' + (r?.reason ?? 'the pane is not drawn yet') }
    if (pane.isShown) return { text: 'loom pane opened; ctrl+x tab to use it.' }
    const front = (await $.ui.panes()).find((p: any) => p.isShown)
    return { text: 'loom pane opened behind ' + (front?.title ?? 'another pane') + '; switch pane tabs to bring it forward.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($: any, e: any) => {
    const ui = $.ui.resolve(e)
    const { Box, Button, Text } = ui
    const { value: stored } = await $.state.get(TAB)
    await $.state.get(TICK) // subscribes this drawing to every bump
    const tab: Tab = TABS.includes(stored) ? stored : 'agents'
    const body = VIEWS[tab](ui)
    if (tab === 'errors') gate.tel.errors.markSeen()
    const unseen = gate.tel.errors.unseen
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          {TABS.map(t => (
            <Button key={t} hotkey={String(TABS.indexOf(t) + 1)} onPress={() => select($, t)}>
              {(t === tab ? '[' + LABEL[t] + ']' : LABEL[t]) + (t === 'errors' && unseen > 0 ? ' (' + unseen + ')' : '') + '  '}
            </Button>
          ))}
        </Box>
        {body}
      </Box>
    )
  })

  // One quiet line per loom spawn in the main chat. The rows stay as a stub until the owner confirms removal visually.
  on('ui.render', { component: 'ToolUse' } as any, async ($: any, e: any, next: any) => {
    const input: any = e.props.input
    if (e.props.tool !== 'Agent' || !isLoomType(input?.subagent_type)) return next(e)
    const { Text } = $.ui.resolve(e)
    await tickSub($)
    const id = spawnTool.get(e.props.tool_use_id)
    const name = nameOf(id, String(input.subagent_type).replace(/^loom:/, ''))
    return <Text dimColor>{stub(name, statusOf(id))}</Text>
  })

  // Claude Code folds parallel Agent calls into a ToolGroup: all loom -> one line; mixed -> unfold so each call is its own ToolUse row (loom ones stubbed, others normal).
  on('ui.render', { component: 'ToolGroup' } as any, async ($: any, e: any, next: any) => {
    const calls: readonly any[] = e.props.calls
    const loom = calls.filter(isLoomCall)
    if (!loom.length) return next(e)
    if (loom.length < calls.length) return next({ ...e, props: { ...e.props, isExpanded: true } })
    await tickSub($)
    const { Text } = $.ui.resolve(e)
    const counts = new Map<string, number>()
    for (const c of loom) {
      const s = statusOf(spawnTool.get(c.tool_use_id))
      counts.set(s, (counts.get(s) ?? 0) + 1)
    }
    const what = [...counts].map(([s, n]) => (counts.size > 1 ? n + ' ' : '') + s).join(', ')
    return <Text dimColor>{stub(loom.length + ' agents', what)}</Text>
  })

  on('ui.render', { component: 'UserMessage' } as any, async ($: any, e: any, next: any) => {
    const id = e.props.task?.id
    const who = id && gate.registry.all().find(x => x.id === id && x.id !== MAIN)
    if (e.props.origin?.kind !== 'task-notification' || !who) return next(e)
    await tickSub($)
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{stub(who.instance, statusOf(who.id))}</Text>
  })

  on('ui.render', { component: 'AgentRow' } as any, async ($: any, e: any, next: any) => {
    if (!isLoomType(e.props.type)) return next(e)
    await tickSub($)
    return next({ ...e, props: { ...e.props, body: stub(nameOf(e.props.id, e.props.type), statusOf(e.props.id)) } })
  })
}
