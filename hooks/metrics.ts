import type { Cost } from './registry'

export type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }

export type AgentM = {
  id: string
  role: string
  instance: string
  model?: string
  worktree: string
  startedAt: number
  endedAt?: number
  status: string
  activeMs: number
  turns: number
  turnMaxMs: number
  turnMs: number[]
  steps: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  costUsd?: number
  costUnknown: boolean
  toolCalls: Record<string, number>
  toolErrors: number
  toolMs: number
  claims: number
  deniedClaim: number
  deniedStale: number
  deniedPlan: number
  sent: number
  received: number
  posts: number
  wakes: number
  firstToolMs?: number
  toolMsList: number[]
  files: Set<string>
}

export type SessionTotals = {
  agents: number
  spawnsByRole: Record<string, number>
  peakConcurrent: number
  wallMs: number
  turns: number
  steps: number
  activeMs: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  costUsd: number
  costUnknown: boolean
  toolCalls: number
  toolErrors: number
  toolMs: number
  claims: number
  deniedClaim: number
  deniedStale: number
  deniedPlan: number
  sent: number
  received: number
  posts: number
  wakes: number
  turnsPerAgent: number
  postsByKind: Record<string, number>
  forks: number
  changedFiles: number
  turnP50Ms: number | null
  turnP95Ms: number | null
  toolP50Ms: number | null
  toolP95Ms: number | null
  firstToolP50Ms: number | null
  firstToolP95Ms: number | null
  replyP50Ms: number | null
  replyP95Ms: number | null
  costPerChangedFileUsd: number | null
  costPerPostUsd: number | null
  cacheHitRate: number | null
  mainCostUsd?: number
  mainCostUnknown: boolean
  rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]
}

const KEEP_TURNS = 100
const round = (n: number) => Math.round(n * 1e6) / 1e6
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

// Nearest-rank percentile; null when there is nothing to measure.
export function pct(xs: readonly number[], p: number): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!
}

// cacheRead / (input + cacheRead + cacheWrite)
export function cacheHit(m: { input: number; cacheRead: number; cacheWrite: number }): number | null {
  const all = m.input + m.cacheRead + m.cacheWrite
  return all ? Math.round((m.cacheRead / all) * 1e4) / 1e4 : null
}

const per = (usd: number, n: number) => (n ? round(usd / n) : null)

export { per }

export class Metrics {
  readonly agents = new Map<string, AgentM>()
  readonly spawnsByRole: Record<string, number> = {}
  peak = 0
  forks = 0
  readonly postsByKind: Record<string, number> = {}
  readonly postReplyMs: number[] = []
  mainCost?: Cost
  rateLimits: SessionTotals['rateLimits'] = []

  constructor(public startedAt = 0) {}

  ensure(who: { id: string; role: string; instance: string; worktree: string }, now: number): AgentM {
    let m = this.agents.get(who.id)
    if (!m) {
      m = { id: who.id, role: who.role, instance: who.instance, worktree: who.worktree, startedAt: now, status: 'running', activeMs: 0, turns: 0, turnMaxMs: 0, turnMs: [], steps: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUnknown: true, toolCalls: {}, toolErrors: 0, toolMs: 0, claims: 0, deniedClaim: 0, deniedStale: 0, deniedPlan: 0, sent: 0, received: 0, posts: 0, wakes: 0, toolMsList: [], files: new Set() }
      this.agents.set(who.id, m)
      if (who.id !== 'main') this.spawnsByRole[who.role] = (this.spawnsByRole[who.role] ?? 0) + 1
    }
    m.worktree = who.worktree
    return m
  }

  turn(m: AgentM, ms: number, u?: Usage): void {
    m.turns++
    m.activeMs += ms
    m.turnMaxMs = Math.max(m.turnMaxMs, ms)
    m.turnMs.push(ms)
    if (m.turnMs.length > KEEP_TURNS) m.turnMs.shift()
    m.input += u?.input_tokens ?? 0
    m.output += u?.output_tokens ?? 0
    m.cacheRead += u?.cache_read_input_tokens ?? 0
    m.cacheWrite += u?.cache_creation_input_tokens ?? 0
  }

  turnMeanMs(m: AgentM): number {
    return m.turns ? m.activeMs / m.turns : 0
  }

  setCost(m: AgentM, c: Cost | undefined): void {
    if (!c) return
    m.costUsd = c.usd
    m.costUnknown = c.hasUnknownPrice === true
  }

  concurrent(n: number): void {
    this.peak = Math.max(this.peak, n)
  }

  tool(m: AgentM, ms: number): void {
    m.toolMsList.push(ms)
    if (m.toolMsList.length > KEEP_TURNS) m.toolMsList.shift()
  }

  post(kind: string, replyMs?: number): void {
    this.postsByKind[kind] = (this.postsByKind[kind] ?? 0) + 1
    if (replyMs !== undefined) {
      this.postReplyMs.push(replyMs)
      if (this.postReplyMs.length > KEEP_TURNS) this.postReplyMs.shift()
    }
  }

  totals(now: number): SessionTotals {
    const subs = [...this.agents.values()].filter(a => a.id !== 'main')
    // Counters cover main too; cost stays subagents only (main's is mainCostUsd), `agents` counts subagents.
    const all = [...this.agents.values()]
    const t = (f: (a: AgentM) => number) => sum(all.map(f))
    // shortcut: percentiles cover the last 100 turns and tools per agent, upgrade to a histogram if exact long-run figures matter
    const turns = all.flatMap(a => a.turnMs)
    const tools = all.flatMap(a => a.toolMsList)
    const firsts = subs.flatMap(a => (a.firstToolMs === undefined ? [] : [a.firstToolMs]))
    const files = new Set(all.flatMap(a => [...a.files]))
    const posts = t(a => a.posts)
    const costUsd = round(sum(subs.map(a => a.costUsd ?? 0)))
    return {
      agents: subs.length,
      spawnsByRole: { ...this.spawnsByRole },
      peakConcurrent: this.peak,
      wallMs: Math.max(0, now - this.startedAt),
      turns: t(a => a.turns),
      steps: t(a => a.steps),
      activeMs: t(a => a.activeMs),
      input: t(a => a.input),
      output: t(a => a.output),
      cacheRead: t(a => a.cacheRead),
      cacheWrite: t(a => a.cacheWrite),
      costUsd,
      costUnknown: subs.some(a => a.costUnknown),
      toolCalls: t(a => sum(Object.values(a.toolCalls))),
      toolErrors: t(a => a.toolErrors),
      toolMs: t(a => a.toolMs),
      claims: t(a => a.claims),
      deniedClaim: t(a => a.deniedClaim),
      deniedStale: t(a => a.deniedStale),
      deniedPlan: t(a => a.deniedPlan),
      sent: t(a => a.sent),
      received: t(a => a.received),
      posts,
      wakes: t(a => a.wakes),
      turnsPerAgent: subs.length ? sum(subs.map(a => a.turns)) / subs.length : 0,
      postsByKind: { ...this.postsByKind },
      forks: this.forks,
      changedFiles: files.size,
      turnP50Ms: pct(turns, 50),
      turnP95Ms: pct(turns, 95),
      toolP50Ms: pct(tools, 50),
      toolP95Ms: pct(tools, 95),
      firstToolP50Ms: pct(firsts, 50),
      firstToolP95Ms: pct(firsts, 95),
      replyP50Ms: pct(this.postReplyMs, 50),
      replyP95Ms: pct(this.postReplyMs, 95),
      costPerChangedFileUsd: per(costUsd, files.size),
      costPerPostUsd: per(costUsd, posts),
      cacheHitRate: cacheHit({ input: t(a => a.input), cacheRead: t(a => a.cacheRead), cacheWrite: t(a => a.cacheWrite) }),
      mainCostUsd: this.mainCost?.usd,
      mainCostUnknown: this.mainCost === undefined || this.mainCost.hasUnknownPrice === true,
      rateLimits: this.rateLimits,
    }
  }
}
