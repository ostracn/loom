import type { Register } from 'claude-code'
import { gate } from './state'
import { MAIN } from './registry'
import { fault } from './fault'
import { isAbs, norm, relTo } from './paths'
import type { Post } from './hive'

const PANE = 'loom'
const TAB = { plugin: 'loom', key: 'tab' } as const
const TICK = { plugin: 'loom', key: 'tick' } as const
const TABS = ['swarm', 'hive', 'metrics', 'errors'] as const
type Tab = (typeof TABS)[number]
const SHOWN = 50
const CHAT = 10
const WIDTH = 88
let cols = WIDTH
const BATCH_MS = 2000 // spawns this close together belong to one assistant message
const REDRAW_MS = 250 // at most 4 redraws a second

let opened = false
let dirty = true
let lastSig = ''
let actVer = 0
const spawnTool = new Map<string, { agentId: string; at: number }>() // tool_use_id of a loom Agent call -> agentId
const loomNames = new Set<string>() // teammate names the model gave loom spawns
type Act = { text?: string; path?: string; fresh?: boolean; denied?: boolean }
const act = new Map<string, Act>()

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
const lat = (ms: number | null | undefined) => (ms === null || ms === undefined ? '-' : ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(1) + 's')
const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p
const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '~' : s.padEnd(n))
const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ')
  return t.length > n ? t.slice(0, Math.max(0, n - 1)) + '…' : t
}
const hhmm = (at: number) => new Date(at).toISOString().slice(11, 16)

const PALETTE = ['cyan', 'magenta', 'yellow', 'green', 'blue', 'cyanBright', 'magentaBright', 'yellowBright', 'greenBright', 'blueBright']
export const colorOf = (instance: string) => {
  let h = 2166136261
  for (let i = 0; i < instance.length; i++) h = Math.imul(h ^ instance.charCodeAt(i), 16777619)
  return PALETTE[(h >>> 0) % PALETTE.length]!
}
export const KIND_COLORS: Record<string, string> = { plan: 'cyan', idea: 'blue', finding: 'yellow', decision: 'green', question: 'magenta', reply: 'gray', dm: 'gray' }

const GLYPH: Record<string, string> = { running: '●', pending: '●', waiting: '◐', idle: '○', completed: '✓', failed: '✗', killed: '✗', stopped: '✗' }
const bucket = (e: { isLive: boolean; status: string }) => (!e.isLive ? 'done' : e.status === 'idle' || e.status === 'waiting' ? 'idle' : 'live')

// Everything the drawing shows, as one string: a change in it is a reason to redraw.
function signature(): string {
  const m = gate.tel.metrics
  let n = 0
  for (const a of m.agents.values()) n += a.turns + a.steps + a.input + a.output + Object.values(a.toolCalls).reduce((x, y) => x + y, 0)
  return [n, actVer, gate.hive.posts.length, gate.tel.errors.total, gate.tel.errors.unseen, gate.mailbox.messages.length, gate.claims.list().length, gate.registry.all().map(e => e.id + e.status + e.isLive).join()].join('|')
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

const slot = (id: string) => {
  let a = act.get(id)
  if (!a) act.set(id, (a = {}))
  return a
}

function track(e: any): void {
  if (e.type === 'read' || e.type === 'write' || e.type === 'claim') {
    const a = slot(e.agentId)
    a.path = base(e.path)
    a.fresh = true
  } else if (e.type === 'post') {
    const a = slot(e.fromId)
    a.text = 'posting ' + e.kind
  } else if (e.type === 'tool') {
    const a = slot(e.agentId)
    const t = String(e.tool).replace(/^mcp__loom__/, '')
    if (t === 'loom_post') a.text = a.text?.startsWith('posting') ? a.text : 'posting'
    else if (t === 'loom_send') a.text = 'messaging'
    else if (t === 'loom_fork') a.text = 'forking'
    else if (t === 'loom_hive') a.text = 'reading hive'
    else a.text = t + (a.fresh && a.path ? ' ' + a.path : '')
    a.fresh = false
    a.denied = e.denied === true
  } else return
  actVer++
}

type Conv = { at: number; id?: string; who: string; kind: string; text: string; re?: string; files?: string[] }
const fromPosts = (): Conv[] => gate.hive.posts.map((p: Post) => ({ at: p.at, id: p.id, who: p.from, kind: p.kind, text: p.text, re: p.re, files: p.files }))
const directs = (): Conv[] =>
  gate.mailbox.messages.filter(m => m.kind === 'direct').map(m => ({ at: m.at, who: m.from, kind: 'dm', text: (m.to.length ? '-> ' + m.to.map(id => nameOf(id, id)).join(', ') + ': ' : '') + m.text }))

// Paths shown relative to the session worktree, forward slashes; a file outside it shows its name only.
const relFile = (f: string) => {
  const p = norm(f)
  const r = relTo(norm(gate.registry.get(undefined).worktree), p)
  return r === p && isAbs(p) ? base(p) : r
}
const filesLine = (Text: any, files: string[] | undefined, indent: string) =>
  files?.length ? <Text dimColor>{clip(indent + '↳ files: ' + files.map(relFile).join(', '), cols)}</Text> : null
const badge = (Text: any, kind: string) => (
  <Text color={KIND_COLORS[kind]} dimColor={kind === 'reply' || kind === 'dm'} bold>
    {pad(kind.toUpperCase(), 9)}
  </Text>
)

// A post or message line: dim id and time, author in the agent's colour, fixed-width kind badge, text cut to the pane.
function feedLine(ui: { Box: any; Text: any }, i: Conv, head: string, re: string) {
  const { Box, Text } = ui
  const room = cols - head.length - i.who.length - 1 - 9 - re.length
  return (
    <Box flexDirection="row">
      <Text dimColor>{head}</Text>
      <Text color={colorOf(i.who)}>{i.who + ' '}</Text>
      {badge(Text, i.kind)}
      {re ? <Text dimColor>{re}</Text> : null}
      <Text>{clip(i.text, room)}</Text>
    </Box>
  )
}

// Newest CHAT items, oldest first; a reply sits under its parent when that is in view, else it says "re #id".
function conversation(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const items = [...fromPosts(), ...directs()].sort((a, b) => a.at - b.at).slice(-CHAT)
  if (!items.length) return <Text dimColor>No conversation yet. Agents talk here with loom_post and loom_send.</Text>
  const inView = new Set(items.filter(i => i.id !== undefined).map(i => i.id))
  const kids = new Map<string, Conv[]>()
  const roots: Conv[] = []
  for (const i of items) {
    if (i.kind === 'reply' && i.re !== undefined && inView.has(i.re)) kids.set(i.re, [...(kids.get(i.re) ?? []), i])
    else roots.push(i)
  }
  const line = (i: Conv, nested: boolean) => {
    const head = nested ? `  ↳ #${i.id} ${hhmm(i.at)} ` : (i.id !== undefined ? '#' + i.id + ' ' : '') + hhmm(i.at) + ' '
    const re = !nested && i.kind === 'reply' && i.re !== undefined ? 're #' + i.re + ' ' : ''
    return (
      <Box flexDirection="column">
        {feedLine(ui, i, head, re)}
        {filesLine(Text, i.files, nested ? '    ' : '  ')}
      </Box>
    )
  }
  return (
    <Box flexDirection="column">
      {roots.flatMap(r => [line(r, false), ...(r.id !== undefined ? (kids.get(r.id) ?? []) : []).map(k => line(k, true))])}
    </Box>
  )
}

const stateColor = (e: { isLive: boolean; status: string }, denied?: boolean) =>
  !e.isLive ? (e.status === 'completed' ? undefined : 'red') : denied ? 'yellow' : bucket(e) === 'idle' ? 'yellow' : 'green'

export function swarmView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const now = Date.now()
  const rows = gate.registry.all().filter(e => e.id !== MAIN)
  const held = new Map<string, number>()
  for (const c of gate.claims.list()) held.set(c.holderId, (held.get(c.holderId) ?? 0) + 1)
  const ids = new Set(rows.map(e => e.id))
  const kids = new Map<string, typeof rows>()
  const roots: typeof rows = []
  for (const e of rows) {
    if (e.parentId && ids.has(e.parentId) && e.parentId !== e.id) kids.set(e.parentId, [...(kids.get(e.parentId) ?? []), e])
    else roots.push(e)
  }
  const seen = new Set<string>()
  const draw = (e: (typeof rows)[number], depth: number): any[] => {
    if (seen.has(e.id)) return []
    seen.add(e.id)
    const a = gate.tel.metrics.agents.get(e.id)
    const x = act.get(e.id)
    const denied = x?.denied && e.isLive
    const g = denied ? '◐' : (GLYPH[e.status] ?? '●')
    const activity = !e.isLive ? e.status : x?.text ?? (bucket(e) === 'idle' ? 'idle' : 'starting')
    const n = held.get(e.id) ?? 0
    const prefix = depth ? '  '.repeat(depth - 1) + '└ ' : ''
    const end = a?.endedAt ?? (e.isLive ? now : undefined)
    const color = stateColor(e, denied)
    const self = (
      <Box flexDirection="row">
        <Text color={color} dimColor={!color}>{prefix + g + ' '}</Text>
        <Text color={colorOf(e.instance)} bold>{pad(e.instance, Math.max(10, 22 - prefix.length))}</Text>
        <Text color={color} dimColor={!color}>{pad(activity, 26)}</Text>
        <Text dimColor>{pad(n + ' cl', 6) + pad(a ? cost(a.costUsd, a.costUnknown) : 'unknown', 9) + pad((a?.turns ?? 0) + 't', 5) + (end === undefined ? '' : dur(end - e.startTime))}</Text>
      </Box>
    )
    return [self, ...(kids.get(e.id) ?? []).flatMap(k => draw(k, depth + 1))]
  }
  return (
    <Box flexDirection="column">
      {rows.length ? roots.flatMap(r => draw(r, 0)) : <Text dimColor>No loom agents yet. Spawn one with a loom: subagent type.</Text>}
      <Text bold>conversation</Text>
      {conversation(ui)}
    </Box>
  )
}

export function hiveView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const posts = gate.hive.posts
  if (!posts.length) return <Text dimColor>No posts yet. Agents post a plan before their first tool.</Text>
  const ids = new Set(posts.map(p => p.id))
  const kids = new Map<string, Post[]>()
  const pos = new Map(posts.map((p, i) => [p.id, i]))
  const roots: Post[] = []
  for (const p of posts) {
    if (p.re !== undefined && ids.has(p.re)) kids.set(p.re, [...(kids.get(p.re) ?? []), p])
    else roots.push(p)
  }
  const last = (p: Post): number => Math.max(pos.get(p.id) ?? 0, ...(kids.get(p.id) ?? []).map(last))
  const draw = (p: Post, depth: number): any[] => {
    const ind = depth ? '  '.repeat(depth) + '↳ ' : ''
    const self = (
      <Box flexDirection="column">
        {feedLine(ui, { at: p.at, id: p.id, who: p.from, kind: p.kind, text: p.text }, `${ind}#${p.id} ${hhmm(p.at)} `, '')}
        {filesLine(Text, p.files, '  '.repeat(depth + 1))}
      </Box>
    )
    return [self, ...(kids.get(p.id) ?? []).flatMap(k => draw(k, depth + 1))]
  }
  const threads = [...roots].sort((a, b) => last(b) - last(a)).slice(0, SHOWN)
  return <Box flexDirection="column">{threads.flatMap(r => draw(r, 0))}</Box>
}

export function metricsView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const now = Date.now()
  const t = gate.tel.metrics.totals(now)
  const per = [...gate.tel.metrics.agents.values()].filter(a => a.id !== MAIN)
  const usd = (n: number | null | undefined, unknown = false) => (unknown || n === null || n === undefined ? 'unknown' : '~$' + n.toFixed(4))
  const dms = gate.mailbox.messages.filter(m => m.kind === 'direct').length
  const reg = new Map(gate.registry.all().map(e => [e.id, e]))
  const pair = (a: number | null, b: number | null) => `p50 ${lat(a)}  p95 ${lat(b)}`
  const cells = (...c: [string, string][]) => (
    <Box flexDirection="row">
      {c.map(([l, v]) => [<Text key={l} dimColor>{pad(l, 19)}</Text>, <Text key={l + '='}>{pad(v, 24)}</Text>])}
    </Box>
  )
  const money = per.map(a => (a.costUnknown ? 0 : (a.costUsd ?? 0)))
  const top = Math.max(0, ...money)
  return (
    <Box flexDirection="column">
      <Text bold>Speed</Text>
      {cells(['spawn to first tool', pair(t.firstToolP50Ms, t.firstToolP95Ms)], ['post to first reply', 'p50 ' + lat(t.replyP50Ms)])}
      {cells(['turn', pair(t.turnP50Ms, t.turnP95Ms)], ['tool', pair(t.toolP50Ms, t.toolP95Ms)])}
      <Text bold>Cost (costs are estimates)</Text>
      {cells(['total', usd(t.costUsd, t.costUnknown)], ['main', usd(t.mainCostUsd, t.mainCostUnknown)], ['per agent', usd(t.agents ? t.costUsd / t.agents : null, t.costUnknown)])}
      {cells(['per changed file', usd(t.costPerChangedFileUsd, t.costUnknown)], ['per post', usd(t.costPerPostUsd, t.costUnknown)], ['cache hit', t.cacheHitRate === null ? '-' : Math.round(t.cacheHitRate * 100) + '%'])}
      <Text bold>Work</Text>
      {cells(['agents', String(t.agents)], ['peak', String(t.peakConcurrent)], ['turns', String(t.turns)])}
      {cells(['tool calls', String(t.toolCalls)], ['claims', String(t.claims)], ['denials', String(t.deniedClaim + t.deniedStale)])}
      {cells(['plan refusals', String(t.deniedPlan)], ['posts', String(t.posts)], ['replies', String(t.postsByKind.reply ?? 0)])}
      {cells(['forks', String(t.forks)], ['DMs', String(dms)], ['wakes', String(t.wakes)])}
      {cells(['turns/agent', t.turnsPerAgent.toFixed(1)])}
      <Text bold>Agents</Text>
      {per.length ? (
        <Text dimColor>{pad('instance', 20)}{pad('status', 11)}{pad('turns', 6)}{pad('tokens', 8)}{pad('est. cost', 11)}{pad('1st tool', 9)}{pad('elapsed', 9)}cost share</Text>
      ) : (
        <Text dimColor>No agents yet. Metrics appear once a loom agent runs.</Text>
      )}
      {per.map((a, i) => {
        const e = reg.get(a.id)
        const bar = top > 0 ? '▇'.repeat(Math.round(((money[i] ?? 0) / top) * 10)) : ''
        return (
          <Box flexDirection="row">
            <Text color={colorOf(a.instance)}>{pad(a.instance, 20)}</Text>
            <Text>{pad(e?.status ?? a.status, 11)}{pad(String(a.turns), 6)}{pad(tok(a.input + a.output), 8)}{pad(cost(a.costUsd, a.costUnknown), 11)}{pad(lat(a.firstToolMs), 9)}{pad(dur((a.endedAt ?? now) - a.startedAt), 9)}</Text>
            <Text color={colorOf(a.instance)}>{bar}</Text>
          </Box>
        )
      })}
    </Box>
  )
}

export function errorsView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const es = gate.tel.errors.recent().slice(0, SHOWN)
  if (!es.length) return <Text dimColor>No errors. Hook faults and failed turns land here.</Text>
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

const dot = (Text: any, k: string) => <Text key={k} dimColor>{' · '}</Text>

export function headerView(ui: { Box: any; Text: any }) {
  const { Box, Text } = ui
  const subs = gate.registry.all().filter(e => e.id !== MAIN)
  const n = { live: 0, idle: 0, done: 0 }
  for (const e of subs) n[bucket(e)]++
  const t = gate.tel.metrics.totals(Date.now())
  const unseen = gate.tel.errors.unseen
  const parts: any[][] = [
    [<Text key="l" bold>loom</Text>],
    [<Text key="a" color="green">{'● ' + n.live + ' live'}</Text>, <Text key="b" color="yellow">{'  ○ ' + n.idle + ' idle'}</Text>, <Text key="c" dimColor>{'  ✓ ' + n.done + ' done'}</Text>],
    [<Text key="d">{t.costUnknown ? '~$?' : '~$' + t.costUsd.toFixed(3)}</Text>],
    [<Text key="e">{'turn p50 ' + lat(t.turnP50Ms)}</Text>],
    [<Text key="f">{'posts ' + t.posts}</Text>],
    ...(t.wakes !== undefined ? [[<Text key="g">{'wakes ' + t.wakes}</Text>]] : []),
    ...(unseen > 0 ? [[<Text key="h" color="red">{'⚠ ' + unseen}</Text>]] : []),
  ]
  return <Box flexDirection="row">{parts.flatMap((p, i) => (i ? [dot(Text, 'd' + i), ...p] : p))}</Box>
}


const VIEWS = { swarm: swarmView, hive: hiveView, metrics: metricsView, errors: errorsView }
const LABEL = { swarm: 'Swarm', hive: 'Hive', metrics: 'Metrics', errors: 'Errors' }

// Called from register.ts's session.start: a second session.start hook without a matcher is refused.
export async function paneStart($: any): Promise<void> {
  try {
    await $.command.register({ name: 'loom', description: 'Show the loom pane: swarm, hive, metrics, errors' })
    $.clock.every(REDRAW_MS, () => void bump($).catch(err => fault('pane.bump', err)))
  } catch (err) {
    fault('pane.session.start', err)
  }
}

// Called from register.ts's agent.spawn: the pane opens once, at the first loom spawn; /loom opens it again at any time.
export function paneSpawn($: any, e: any, agentId: string): void {
  if (!isLoomType(e.subagentType)) return
  if (e.tool_use_id) spawnTool.set(e.tool_use_id, { agentId, at: Date.now() })
  if (typeof e.name === 'string') loomNames.add(e.name.toLowerCase())
  if (opened) return
  opened = true
  try {
    void Promise.resolve(open($)).catch(err => fault('pane.open', err))
  } catch (err) {
    fault('pane.open', err)
  }
}

// The loom calls of the same assistant message as this one: spawns that landed within BATCH_MS of each other.
function batchOf(toolUseId: string): string[] {
  const all = [...spawnTool].sort((a, b) => a[1].at - b[1].at)
  const i = all.findIndex(([id]) => id === toolUseId)
  if (i < 0) return []
  let lo = i
  while (lo > 0 && all[lo]![1].at - all[lo - 1]![1].at <= BATCH_MS) lo--
  let hi = i
  while (hi < all.length - 1 && all[hi + 1]![1].at - all[hi]![1].at <= BATCH_MS) hi++
  return all.slice(lo, hi + 1).map(([id]) => id)
}

const sameName = (a: string, b: string) => a === b || a.replace(/-\d+$/, '') === b.replace(/-\d+$/, '')
// Host protocol JSON ({"type": "idle_notification", ...}) is plumbing, not conversation.
function isProtocol(text: unknown): any {
  if (typeof text !== 'string' || !text.trimStart().startsWith('{')) return undefined
  try {
    const o = JSON.parse(text)
    return o && typeof o === 'object' && !Array.isArray(o) && typeof o.type === 'string' ? o : undefined
  } catch {
    return undefined
  }
}
function fromLoom(name: string | undefined): boolean {
  if (!name) return false
  const n = name.toLowerCase()
  if ([...loomNames].some(x => sameName(x, n))) return true
  return gate.registry.all().some(e => e.id !== MAIN && e.isLoom && [e.instance, e.role, e.id, e.role + '-' + e.instance.split('#')[1]].some(x => sameName(x.toLowerCase(), n)))
}

export const register: Register = on => {
  gate.bus.on(e => {
    dirty = true
    track(e)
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
    const tab: Tab = TABS.includes(stored) ? stored : 'swarm'
    cols = Math.max(40, (Number(e.props?.bodyColumns) || WIDTH + 2) - 2)
    const body = VIEWS[tab](ui)
    if (tab === 'errors') gate.tel.errors.markSeen()
    const unseen = gate.tel.errors.unseen
    return (
      <Box flexDirection="column">
        {headerView(ui)}
        <Box flexDirection="row">
          {TABS.map(t => (
            <Button key={t} hotkey={String(TABS.indexOf(t) + 1)} onPress={() => select($, t)}>
              <Text bold={t === tab} inverse={t === tab} dimColor={t !== tab}>{' ' + (TABS.indexOf(t) + 1) + ' ' + LABEL[t] + ' '}</Text>
              {t === 'errors' && unseen > 0 ? <Text color="red">{' ' + unseen + ' '}</Text> : null}
              <Text>{'  '}</Text>
            </Button>
          ))}
        </Box>
        {body}
      </Box>
    )
  })

  // One quiet line per loom spawn in the main chat; parallel spawns share the first call's line and the rest draw nothing.
  on('ui.render', { component: 'ToolUse' } as any, async ($: any, e: any, next: any) => {
    const input: any = e.props.input
    if (e.props.tool !== 'Agent') return next(e)
    const known = spawnTool.get(e.props.tool_use_id)
    const empty = !input || typeof input !== 'object' || Object.keys(input).length === 0
    if (empty && known) {
      const { Box } = $.ui.resolve(e)
      await tickSub($)
      return <Box />
    }
    if (!isLoomType(input?.subagent_type)) return next(e)
    if (typeof input.name === 'string') loomNames.add(input.name.toLowerCase())
    const { Text } = $.ui.resolve(e)
    await tickSub($)
    const batch = batchOf(e.props.tool_use_id)
    if (batch.length > 1) {
      const ids = batch.map(b => spawnTool.get(b)!.agentId)
      const counts = new Map<string, number>()
      for (const a of ids) counts.set(statusOf(a), (counts.get(statusOf(a)) ?? 0) + 1)
      const what = [...counts].map(([s, n]) => (counts.size > 1 ? n + ' ' : '') + s).join(', ')
      return <Text dimColor>{`loom: ${ids.length} agents (${ids.map(a => nameOf(a, a)).join(', ')}) ${what} (see /loom)`}</Text>
    }
    const name = nameOf(known?.agentId, String(input.subagent_type).replace(/^loom:/, ''))
    return <Text dimColor>{stub(name, statusOf(known?.agentId))}</Text>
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
      const s = statusOf(spawnTool.get(c.tool_use_id)?.agentId)
      counts.set(s, (counts.get(s) ?? 0) + 1)
    }
    const what = [...counts].map(([s, n]) => (counts.size > 1 ? n + ' ' : '') + s).join(', ')
    return <Text dimColor>{stub(loom.length + ' agents', what)}</Text>
  })

  on('ui.render', { component: 'UserMessage' } as any, async ($: any, e: any, next: any) => {
    const id = e.props.task?.id
    const who = id && gate.registry.all().find(x => x.id === id && x.id !== MAIN)
    if (e.props.origin?.kind === 'task-notification' && who) {
      await tickSub($)
      const { Text } = $.ui.resolve(e)
      return <Text dimColor>{stub(who.instance, statusOf(who.id))}</Text>
    }
    if (e.props.isExpanded) return next(e)
    const o = isProtocol(e.props.text)
    if (!o) return next(e)
    await tickSub($)
    if (!fromLoom(e.props.from?.name ?? (typeof o.from === 'string' ? o.from : undefined))) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'AgentRow' } as any, async ($: any, e: any, next: any) => {
    if (!isLoomType(e.props.type)) return next(e)
    if (typeof e.props.name === 'string') loomNames.add(e.props.name.toLowerCase())
    await tickSub($)
    return next({ ...e, props: { ...e.props, body: stub(nameOf(e.props.id, e.props.type), statusOf(e.props.id)) } })
  })
}
