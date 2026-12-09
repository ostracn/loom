import type { Bus, LoomEvent } from './bus'
import { apiKind, ErrorLog, type ErrorKind } from './errors'
import { LogWriter, type LogDeps } from './log'
import { cacheHit, Metrics, pct, per, type Usage } from './metrics'
import { isEnded, MAIN, type AgentLite, type AgentRegistry, type Cost } from './registry'

export type TelemetryDeps = { bus: Bus; registry: AgentRegistry; now(): number }
export type SessionUsageLite = { cost?: Cost; rateLimits?: { kind: string; percentUsed: number; resetsAt?: string }[] }

// Counts and ids only: records never take prompts, model output, file text or tool output.
export class Telemetry {
  readonly metrics: Metrics
  readonly errors = new ErrorLog()
  readonly writer: LogWriter
  debug: (text: string) => void = () => {}
  target: LogDeps['target'] = () => undefined
  write: LogDeps['write'] = async () => {}
  private logFailureShown = false
  private reported = new Set<string>()

  constructor(private d: TelemetryDeps, opts: { maxBytes?: number; minMs?: number } = {}) {
    this.metrics = new Metrics(d.now())
    this.writer = new LogWriter({
      target: () => this.target(),
      write: (p, t) => this.write(p, t),
      now: d.now,
      onFail: err => this.logFailed(err),
      ...opts,
    })
    d.bus.on(e => this.onBus(e))
  }

  private who(agentId: string | undefined) {
    const e = this.d.registry.get(agentId)
    return { id: e.id, role: e.role, instance: e.instance, worktree: e.worktree }
  }

  private agent(agentId: string | undefined) {
    return this.metrics.ensure(this.who(agentId), this.d.now())
  }

  private rec(type: string, fields: Record<string, unknown>): void {
    this.writer.push({ type, at: this.d.now(), ...fields })
  }

  error(kind: ErrorKind, agentId: string | undefined, message: string): void {
    try {
      const w = this.who(agentId)
      const at = this.d.now()
      this.errors.add({ at, kind, agentId: w.id, role: w.role, instance: w.instance, worktree: w.worktree, message })
      this.rec('error', { kind, agentId: w.id, role: w.role, instance: w.instance, worktree: w.worktree, message })
      if (kind === 'loom-fault') this.debug(`loom: ${message}`)
    } catch {}
  }

  private logFailed(err: unknown): void {
    if (this.logFailureShown) return
    this.logFailureShown = true
    const message = `could not write the loom log: ${err instanceof Error ? err.message : String(err)}`
    this.errors.add({ at: this.d.now(), kind: 'log-failure', message })
    try {
      this.debug('loom: ' + message)
    } catch {}
  }

  private onBus(e: LoomEvent): void {
    try {
      if (e.type === 'error') this.error('loom-fault', undefined, `${e.where}: ${e.message}`)
      else if (e.type === 'claim') {
        this.agent(e.agentId).claims++
        this.rec('claim', { agentId: e.agentId, instance: e.instance, worktree: e.worktree, path: e.path, action: 'claim' })
      } else if (e.type === 'release') {
        this.rec('claim', { agentId: e.agentId, instance: e.instance, worktree: e.worktree, path: e.path, action: 'release', reason: e.reason })
      } else if (e.type === 'deny') {
        const m = this.agent(e.agentId)
        if (e.kind === 'claim') m.deniedClaim++
        if (e.kind === 'stale') m.deniedStale++
        if (e.kind === 'plan') m.deniedPlan++
        this.rec('deny', { agentId: e.agentId, instance: e.instance, kind: e.kind, path: e.path })
      } else if (e.type === 'tool') {
        const m = this.agent(e.agentId)
        if (m.firstToolMs === undefined && m.id !== MAIN) m.firstToolMs = Math.max(0, this.d.now() - m.startedAt - e.ms)
        this.metrics.tool(m, e.ms)
        m.toolCalls[e.tool] = (m.toolCalls[e.tool] ?? 0) + 1
        m.toolMs += e.ms
        if (e.isError && !e.denied) {
          m.toolErrors++
          this.error('tool-error', e.agentId, `${e.tool} returned an error`)
        }
        this.rec('tool', { agentId: e.agentId, tool: e.tool, ms: e.ms, isError: e.isError, denied: e.denied === true })
      } else if (e.type === 'message') {
        this.agent(e.fromId).sent += e.toIds.length
        for (const id of e.toIds) this.agent(id).received++
        this.agent(e.fromId).wakes += e.toIds.filter(id => id !== MAIN).length
        this.rec('message', { kind: e.kind, fromId: e.fromId, delivered: e.toIds.length, failed: e.failed.length })
      } else if (e.type === 'post') {
        this.agent(e.fromId).posts++
        this.metrics.post(e.kind, e.replyMs)
        this.rec('post', { postId: e.postId, kind: e.kind, fromId: e.fromId, role: e.role, re: e.re ?? null, files: e.files, replyMs: e.replyMs ?? null })
      } else if (e.type === 'write') {
        if (e.ok) this.agent(e.agentId).files.add(e.worktree + '|' + e.path)
      } else if (e.type === 'unversioned') {
        this.rec('unversioned', { agentId: e.agentId, worktree: e.worktree, path: e.path, reason: e.reason })
      }
    } catch {}
  }

  // Latest `$.agent.list()`: model, cost, status, spawn counts, peak concurrency.
  sample(list: readonly AgentLite[]): void {
    try {
      let live = 0
      for (const a of list) {
        const m = this.agent(a.id)
        if (a.model) m.model = a.model
        this.metrics.setCost(m, a.cost)
        if (isEnded(a.status)) this.finish(m.id, a.status)
        else if (a.id !== MAIN) live++
        m.status = isEnded(a.status) ? m.status : a.status
      }
      this.metrics.concurrent(live)
    } catch {}
  }

  spawned(forked = false): void {
    try {
      if (forked) this.metrics.forks++
      this.metrics.concurrent(this.d.registry.live().filter(e => e.id !== MAIN).length)
    } catch {}
  }

  private finish(id: string, status: string): boolean {
    const m = this.metrics.agents.get(id)
    if (!m || m.endedAt !== undefined) return false
    m.endedAt = this.d.now()
    m.status = status
    return true
  }

  turn(e: { agentId?: string; durationMs: number; reason: string; usage?: Usage; turnId?: string; refusal?: { category?: string | null } }): void {
    try {
      const m = this.agent(e.agentId)
      this.metrics.turn(m, e.durationMs, e.usage)
      if (this.reported.has(m.id)) this.agentRec(m)
      this.rec('turn', {
        agentId: m.id, role: m.role, instance: m.instance, worktree: m.worktree, turnId: e.turnId, ms: e.durationMs, reason: e.reason,
        input: e.usage?.input_tokens ?? 0, output: e.usage?.output_tokens ?? 0, cacheRead: e.usage?.cache_read_input_tokens ?? 0, cacheWrite: e.usage?.cache_creation_input_tokens ?? 0,
        costUsd: m.costUsd ?? null, costIsEstimate: true,
      })
      if (e.reason === 'error') this.error('turn-error', e.agentId, 'turn ended in error')
      else if (e.reason === 'aborted') this.error('turn-aborted', e.agentId, 'turn was aborted')
      else if (e.reason === 'refusal') this.error('turn-refusal', e.agentId, `turn was refused${e.refusal?.category ? ' (' + e.refusal.category + ')' : ''}`)
    } catch {}
  }

  step(agentId: string | undefined): void {
    try {
      this.agent(agentId).steps++
    } catch {}
  }

  // agent.report: the agent is done. Writes its record once.
  report(agentId: string, status: 'completed' | 'failed' | 'stopped'): void {
    try {
      const m = this.agent(agentId)
      this.finish(agentId, status)
      m.status = status
      this.reported.add(m.id)
      this.agentRec(m)
      if (status === 'failed') this.error('agent-failed', agentId, 'agent run failed')
      else if (status === 'stopped') this.error('agent-stopped', agentId, 'agent was stopped')
    } catch {}
  }

  // An agent's last turn can land just after its report: the record is written again then, the later one wins.
  private agentRec(m: ReturnType<Telemetry['agent']>): void {
    const { turnMs, toolMsList, files, firstToolMs, ...rest } = m
    this.rec('agent', {
      ...rest,
      spawnToFirstToolMs: firstToolMs ?? null,
      turnP50Ms: pct(turnMs, 50),
      turnP95Ms: pct(turnMs, 95),
      toolP50Ms: pct(toolMsList, 50),
      toolP95Ms: pct(toolMsList, 95),
      changedFiles: files.size,
      costPerChangedFileUsd: m.costUsd === undefined ? null : per(m.costUsd, files.size),
      costPerPostUsd: m.costUsd === undefined ? null : per(m.costUsd, m.posts),
      cacheHitRate: cacheHit(m), turnMeanMs: Math.round(this.metrics.turnMeanMs(m)), costIsEstimate: true, costUsd: m.costUsd ?? null })
  }

  apiError(agentId: string | undefined, error: unknown): void {
    this.error(apiKind(error), agentId, `model API error: ${String(error)}`)
  }

  compaction(agentId: string | undefined, trigger: string): void {
    this.error('compaction', agentId, `conversation compacted (${trigger})`)
  }

  session(u: SessionUsageLite | undefined): void {
    if (!u) return
    if (u.cost) {
      this.metrics.mainCost = u.cost
      this.metrics.setCost(this.agent(MAIN), u.cost)
    }
    if (u.rateLimits) this.metrics.rateLimits = u.rateLimits.map(r => ({ kind: r.kind, percentUsed: r.percentUsed, resetsAt: r.resetsAt }))
  }

  summary() {
    return { ...this.metrics.totals(this.d.now()), errors: this.errors.total, errorsByKind: { ...this.errors.counts }, costIsEstimate: true }
  }

  end(reason: string): Promise<void> {
    try {
      this.rec('session', { reason, ...this.summary() })
    } catch {}
    return this.writer.flush(true)
  }

  tick(): Promise<void> {
    return this.writer.flush(false)
  }
}
