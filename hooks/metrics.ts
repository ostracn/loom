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
  sent: number
  received: number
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
  sent: number
  received: number
  mainCostUsd?: number
  mainCostUnknown: boolean
  rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]
}

const KEEP_TURNS = 100
const round = (n: number) => Math.round(n * 1e6) / 1e6
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

export class Metrics {
  readonly agents = new Map<string, AgentM>()
  readonly spawnsByRole: Record<string, number> = {}
  peak = 0
  mainCost?: Cost
  rateLimits: SessionTotals['rateLimits'] = []

  constructor(public startedAt = 0) {}

  ensure(who: { id: string; role: string; instance: string; worktree: string }, now: number): AgentM {
    let m = this.agents.get(who.id)
    if (!m) {
      m = { id: who.id, role: who.role, instance: who.instance, worktree: who.worktree, startedAt: now, status: 'running', activeMs: 0, turns: 0, turnMaxMs: 0, turnMs: [], steps: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUnknown: true, toolCalls: {}, toolErrors: 0, toolMs: 0, claims: 0, deniedClaim: 0, deniedStale: 0, sent: 0, received: 0 }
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

  totals(now: number): SessionTotals {
    const subs = [...this.agents.values()].filter(a => a.id !== 'main')
    // Counters cover main too; cost stays subagents only (main's is mainCostUsd), `agents` counts subagents.
    const all = [...this.agents.values()]
    const t = (f: (a: AgentM) => number) => sum(all.map(f))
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
      costUsd: round(sum(subs.map(a => a.costUsd ?? 0))),
      costUnknown: subs.some(a => a.costUnknown),
      toolCalls: t(a => sum(Object.values(a.toolCalls))),
      toolErrors: t(a => a.toolErrors),
      toolMs: t(a => a.toolMs),
      claims: t(a => a.claims),
      deniedClaim: t(a => a.deniedClaim),
      deniedStale: t(a => a.deniedStale),
      sent: t(a => a.sent),
      received: t(a => a.received),
      mainCostUsd: this.mainCost?.usd,
      mainCostUnknown: this.mainCost === undefined || this.mainCost.hasUnknownPrice === true,
      rateLimits: this.rateLimits,
    }
  }
}
