import { norm } from './paths'
import type { Who } from './claims'

export type AgentLite = { id: string; type: string; status: string; cwd?: string; startTime?: number; model?: string }
export type Entry = Who & { worktree: string; status: string; isLive: boolean; startTime: number }

export const MAIN = 'main'
const ENDED = new Set(['completed', 'failed', 'killed'])
const REFRESH_MS = 1000

export const roleOf = (type: string) => type.replace(/^loom:/, '')

// Loom's own roster of agents, kept because $.agent.list() is already empty at a subagent's turn.complete.
export class AgentRegistry {
  private m = new Map<string, Entry>()
  private n = new Map<string, number>()
  private last = 0
  private mainCwd = ''

  setMain(cwd: string, now = 0): void {
    this.mainCwd = norm(cwd)
    this.m.set(MAIN, { id: MAIN, role: 'main', instance: 'main', worktree: this.mainCwd, status: 'running', isLive: true, startTime: now })
  }

  needsRefresh(agentId: string | undefined, now: number): boolean {
    return (agentId !== undefined && !this.m.has(agentId)) || now - this.last >= REFRESH_MS
  }

  update(list: readonly AgentLite[], now: number): void {
    this.last = now
    const present = new Set<string>()
    for (const a of list) {
      present.add(a.id)
      const role = roleOf(a.type)
      let e = this.m.get(a.id)
      if (!e) {
        const k = (this.n.get(role) ?? 0) + 1
        this.n.set(role, k)
        e = { id: a.id, role, instance: `${role}#${k}`, worktree: a.cwd ? norm(a.cwd) : this.mainCwd, status: a.status, isLive: true, startTime: a.startTime ?? now }
        this.m.set(a.id, e)
      }
      if (a.cwd) e.worktree = norm(a.cwd)
      e.status = a.status
      e.isLive = !ENDED.has(a.status)
    }
    for (const e of this.m.values()) if (e.id !== MAIN && !present.has(e.id)) e.isLive = false
  }

  markEnded(id: string): void {
    const e = this.m.get(id)
    if (e && id !== MAIN) e.isLive = false
  }

  // The caller as the engine names it: a missing agentId is the main conversation. An id never seen gets a placeholder.
  get(agentId: string | undefined): Entry {
    const id = agentId ?? MAIN
    let e = this.m.get(id)
    if (!e) {
      const k = (this.n.get('agent') ?? 0) + 1
      this.n.set('agent', k)
      this.m.set(id, (e = { id, role: 'agent', instance: `agent#${k}`, worktree: this.mainCwd, status: 'running', isLive: true, startTime: 0 }))
    }
    return e
  }

  all(): Entry[] {
    return [...this.m.values()]
  }

  live(): Entry[] {
    return this.all().filter(e => e.isLive)
  }

  peers(self: Entry): Entry[] {
    return this.live().filter(e => e.id !== self.id && e.worktree === self.worktree)
  }

  byInstance(s: string): Entry | undefined {
    return this.all().find(e => e.instance === s || e.id === s)
  }
}
