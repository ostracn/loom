import { MAIN, type AgentRegistry, type Entry } from './registry'
import { resolvePath } from './paths'

export type Message = { id: number; at: number; kind: 'post' | 'direct'; fromId: string; from: string; text: string; to: string[] }
export type Delivery = { to: string; id: string; isDelivered: boolean; reason?: string }
export type SendFn = (agentId: string, text: string) => Promise<{ isDelivered: boolean; reason?: string }>
export type Target = { agent?: string; role?: string; worktree?: string }

export class Mailbox {
  readonly messages: Message[] = []
  private cursor = new Map<string, number>()
  private nextId = 1

  add(m: Omit<Message, 'id'>): Message {
    const full = { ...m, id: this.nextId++ }
    this.messages.push(full)
    return full
  }

  inbox(agentId: string, all = false): Message[] {
    const from = all ? 0 : this.cursor.get(agentId) ?? 0
    this.cursor.set(agentId, this.nextId - 1)
    return this.messages.filter(m => m.id > from && m.to.includes(agentId))
  }
}

export function resolveTargets(reg: AgentRegistry, sender: Entry, t: Target): { hits: Entry[]; misses: Delivery[] } {
  const hits: Entry[] = []
  const misses: Delivery[] = []
  const wt = t.worktree ? (t.worktree === 'here' ? sender.worktree : resolvePath(sender.worktree, t.worktree)) : undefined
  if (t.agent) {
    const e = reg.byInstance(t.agent)
    if (!e) misses.push({ to: t.agent, id: '', isDelivered: false, reason: `no agent named ${t.agent} in this session` })
    else if (e.id === sender.id) misses.push({ to: e.instance, id: e.id, isDelivered: false, reason: 'you cannot message yourself' })
    else if (!e.isLive) misses.push({ to: e.instance, id: e.id, isDelivered: false, reason: `${e.instance} has ended (status ${e.status})` })
    else hits.push(e)
  } else if (t.role) {
    for (const e of reg.live()) if (e.role === t.role && e.id !== sender.id && (!wt || e.worktree === wt)) hits.push(e)
    if (!hits.length) misses.push({ to: t.role, id: '', isDelivered: false, reason: `no live ${t.role} agent${wt ? ' in ' + wt : ''}` })
  } else {
    for (const e of reg.live()) if (e.id !== sender.id && (!wt || e.worktree === wt)) hits.push(e)
    if (!hits.length) misses.push({ to: 'everyone', id: '', isDelivered: false, reason: 'no other live agent' })
  }
  return { hits, misses }
}

export type SendDeps = { reg: AgentRegistry; box: Mailbox; send: SendFn; now: () => number }

// Attribution is the registry's entry for the engine's agentId; nothing in `text` or the tool input can change it.
export async function sendMessage(d: SendDeps, sender: Entry, kind: 'post' | 'direct', t: Target, text: string, body?: (to: Entry) => string) {
  const { hits, misses } = resolveTargets(d.reg, sender, t)
  const header = `[loom ${kind} from ${sender.instance}] ${text}`
  const results: Delivery[] = [...misses]
  await Promise.all(
    hits.map(async e => {
      if (e.id === MAIN) return void results.push({ to: e.instance, id: e.id, isDelivered: true })
      try {
        const r = await d.send(e.id, body ? body(e) : header)
        results.push({ to: e.instance, id: e.id, isDelivered: r.isDelivered, reason: r.isDelivered ? undefined : r.reason ?? 'refused' })
      } catch (err) {
        results.push({ to: e.instance, id: e.id, isDelivered: false, reason: String(err) })
      }
    }),
  )
  const ok = results.filter(r => r.isDelivered)
  d.box.add({ at: d.now(), kind, fromId: sender.id, from: sender.instance, text, to: ok.map(r => r.id) })
  const bad = results.filter(r => !r.isDelivered)
  const lines = [`Delivered to ${ok.length}: ${ok.map(r => r.to).join(', ') || 'nobody'}.`]
  if (bad.length) lines.push(`Not delivered to ${bad.length}: ${bad.map(r => `${r.to} (${r.reason})`).join('; ')}.`)
  return { results, text: lines.join(' '), delivered: ok.map(r => r.to), toIds: ok.map(r => r.id), failed: bad.map(r => ({ to: r.to, reason: r.reason ?? '' })) }
}
