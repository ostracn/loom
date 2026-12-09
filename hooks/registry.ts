import { norm } from './paths'
import type { Who } from './claims'

export type Cost = { usd: number; hasUnknownPrice?: true }
export type AgentLite = { id: string; type: string; status: string; cwd?: string; root?: string; startTime?: number; model?: string; cost?: Cost; parentId?: string; loom?: boolean }
export type Entry = Who & { worktree: string; cwd: string; status: string; isLive: boolean; startTime: number; isLoom: boolean; parentId?: string }

export const MAIN = 'main'
const ENDED = new Set(['completed', 'failed', 'killed', 'stopped'])
const REFRESH_MS = 1000

export const roleOf = (type: string) => type.replace(/^loom:/, '')
export const isEnded = (status: string) => ENDED.has(status)

// Loom's own roster of agents, kept because $.agent.list() is already empty at a subagent's turn.complete.
// worktree is the git root; cwd is where the agent stands (relative paths resolve against it).
export class AgentRegistry {
  private m = new Map<string, Entry>()
  private n = new Map<string, number>()
  private last = 0
  private mainCwd = ''
  private mainRoot = ''

  setMain(cwd: string, now = 0, root?: string): void {
    this.mainCwd = norm(cwd)
    this.mainRoot = root ?? this.mainCwd
    this.m.set(MAIN, { id: MAIN, role: 'main', instance: 'main', worktree: this.mainRoot, cwd: this.mainCwd, status: 'running', isLive: true, startTime: now, isLoom: false })
  }

  knows(agentId: string): boolean {
    return this.m.has(agentId)
  }

  needsRefresh(agentId: string | undefined, now: number): boolean {
    return (agentId !== undefined && !this.m.has(agentId)) || now - this.last >= REFRESH_MS
  }

  add(a: AgentLite, now: number): Entry {
    const role = roleOf(a.type)
    let e = this.m.get(a.id)
    if (!e) {
      const k = (this.n.get(role) ?? 0) + 1
      this.n.set(role, k)
      const cwd = a.cwd ? norm(a.cwd) : this.mainCwd
      e = { id: a.id, role, instance: `${role}#${k}`, worktree: a.root ?? (a.cwd ? cwd : this.mainRoot), cwd, status: a.status, isLive: true, startTime: a.startTime ?? now, isLoom: false }
      this.m.set(a.id, e)
    }
    if (a.loom === true || a.type.startsWith('loom:')) e.isLoom = true
    if (a.parentId) e.parentId = a.parentId
    if (a.cwd) e.cwd = norm(a.cwd)
    if (a.root) e.worktree = a.root
    else if (a.cwd) e.worktree = e.cwd
    e.status = a.status
    e.isLive = !isEnded(a.status)
    return e
  }

  update(list: readonly AgentLite[], now: number): void {
    this.last = now
    const present = new Set<string>()
    for (const a of list) {
      present.add(a.id)
      this.add(a, now)
    }
    for (const e of this.m.values()) if (e.id !== MAIN && !present.has(e.id)) e.isLive = false
  }

  markEnded(id: string, status?: string): void {
    const e = this.m.get(id)
    if (e && id !== MAIN) {
      e.isLive = false
      if (status) e.status = status
    }
  }

  // The caller as the engine names it: a missing agentId is the main conversation. An id never seen gets a placeholder.
  get(agentId: string | undefined): Entry {
    const id = agentId ?? MAIN
    let e = this.m.get(id)
    if (!e) {
      const k = (this.n.get('agent') ?? 0) + 1
      this.n.set('agent', k)
      this.m.set(id, (e = { id, role: 'agent', instance: `agent#${k}`, worktree: this.mainRoot, cwd: this.mainCwd, status: 'running', isLive: true, startTime: 0, isLoom: false }))
    }
    return e
  }

  all(): Entry[] {
    return [...this.m.values()]
  }

  live(): Entry[] {
    return this.all().filter(e => e.isLive)
  }


  byInstance(s: string): Entry | undefined {
    return this.all().find(e => e.instance === s || e.id === s)
  }
}
