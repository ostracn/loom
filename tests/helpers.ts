import { Gate, type CallInput } from '../hooks/gate'
import type { AgentLite } from '../hooks/registry'

export type Sim = { g: Gate; fs: Map<string, string>; clock: { t: number }; events: any[]; strict: boolean }

export const X = '/wt/x'
export const Y = '/wt/y'
export const f = (wt: string, p: string) => `${wt}/${p}`

export function sim(agents: AgentLite[] = [], opts: { slow?: boolean; git?: string[]; plan?: boolean; fs?: Map<string, string> } = {}): Sim {
  const fs = opts.fs ?? new Map<string, string>()
  const clock = { t: 1_000_000 }
  const g = new Gate({
    read: async p => {
      for (let i = opts.slow ? Math.floor(Math.random() * 6) : 0; i >= 0; i--) await Promise.resolve()
      return fs.get(p) ?? null
    },
    list: async d => [...fs.keys()].filter(k => k.startsWith(d + '/') && !k.slice(d.length + 1).includes('/')).map(k => k.slice(d.length + 1)),
    now: () => clock.t,
    exists: async p => (opts.git ?? [X, Y]).some(r => p === r + '/.git'),
  })
  g.registry.setMain(X, clock.t)
  g.registry.update(agents, clock.t)
  if (!opts.plan) for (const a of agents) g.hive.planned.add(a.id)
  const events: any[] = []
  g.bus.on(e => events.push(e))
  return { g, fs, clock, events, strict: opts.plan === true }
}

export const agent = (id: string, role: string, cwd = X): AgentLite => ({ id, type: 'loom:' + role, status: 'running', cwd })

// One tool call through the gate the way register.ts runs it; `run` stands for the tool.
export async function call(s: Sim, e: CallInput, run: () => { isError?: boolean } = () => ({})) {
  if (!s.strict && e.agentId) s.g.hive.planned.add(e.agentId)
  const v = await s.g.before(e)
  if ('deny' in v) return { denied: v.deny }
  const r = run()
  await s.g.after(e, v.pending, r)
  return { denied: undefined, notices: s.g.deliver(e.agentId) }
}

export const edit = (s: Sim, agentId: string | undefined, path: string, text: string, opts: { fail?: boolean; tool?: string } = {}) =>
  call(s, { tool: opts.tool ?? 'Edit', agentId, file_path: path }, () => {
    if (opts.fail) return { isError: true }
    s.fs.set(path, text)
    return {}
  })

export const read = (s: Sim, agentId: string | undefined, path: string) => call(s, { tool: 'Read', agentId, file_path: path })
