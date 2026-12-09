import { Bus } from './bus'
import { ClaimTable, denyText, type Who } from './claims'
import { Mailbox, sendMessage, type SendFn, type Target } from './messaging'
import { NoticeQueue } from './notices'
import { resolvePath } from './paths'
import { AgentRegistry, type Entry } from './registry'
import { VersionTable, vkey } from './versions'

export const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
export const DEFAULT_IDLE_MS = 120_000

export type GateIo = { read(path: string): Promise<string | null>; now(): number }
export type CallInput = { tool: string; agentId?: string; file_path?: string; notebook_path?: string; [k: string]: unknown }
export type Pending = { entry: Entry; worktree: string; path: string; key: string; isNew: boolean; before: number }
export type Verdict = { deny: string } | { pending?: Pending }
export type After = { deny?: unknown; isError?: unknown }

const who = (e: Entry): Who => ({ id: e.id, role: e.role, instance: e.instance })
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err))

export class Gate {
  readonly bus = new Bus()
  readonly claims = new ClaimTable()
  readonly versions = new VersionTable()
  readonly registry = new AgentRegistry()
  readonly notices = new NoticeQueue()
  readonly mailbox = new Mailbox()
  idleMs = DEFAULT_IDLE_MS

  constructor(public io: GateIo) {}

  private target(e: CallInput) {
    const entry = this.registry.get(e.agentId)
    const raw = e.tool === 'NotebookEdit' ? e.notebook_path ?? e.file_path : e.file_path ?? e.notebook_path
    if (typeof raw !== 'string' || !raw) return undefined
    const path = resolvePath(entry.worktree, raw)
    return { entry, worktree: entry.worktree, path, key: vkey(entry.worktree, path) }
  }

  // Runs before the tool. Writes: claim, then stale check, all synchronous after the one disk read, and failing closed.
  async before(e: CallInput): Promise<Verdict> {
    const isWrite = WRITE_TOOLS.has(e.tool)
    if (!isWrite && e.tool !== 'Read') return {}
    const t = this.target(e)
    if (!t) return {}
    if (!isWrite) return { pending: { ...t, isNew: false, before: 0 } }
    try {
      const text = await this.io.read(t.path)
      const { entry: ver, isOutside } = this.versions.observe(t.key, text)
      if (isOutside) this.bus.emit({ type: 'outside-change', worktree: t.worktree, path: t.path, version: ver.version })
      const now = this.io.now()
      const got = this.claims.acquire(t.worktree, t.path, who(t.entry), now)
      if (!got.ok) return this.deny('claim', t.entry, t.path, denyText(got.claim, now))
      const stale = this.versions.checkStale(t.entry.id, t.key)
      if (stale) {
        if (got.isNew) this.claims.release(t.worktree, t.path, who(t.entry))
        return this.deny(
          'stale',
          t.entry,
          t.path,
          `loom: ${t.path} changed since you read it: you saw v${stale.seen}, it is now v${stale.current} (last change by ${stale.lastWriter}). Changes v${stale.seen} to v${stale.current}:\n${stale.diff}\nRead the file again before editing it.`,
        )
      }
      if (got.isNew) this.bus.emit({ type: 'claim', worktree: t.worktree, path: t.path, agentId: t.entry.id, instance: t.entry.instance })
      return { pending: { ...t, isNew: got.isNew, before: ver.version } }
    } catch (err) {
      this.bus.emit({ type: 'error', where: 'gate.before', message: msg(err) })
      return this.deny('check', t.entry, t.path, `loom could not verify the claim on ${t.path} (${msg(err)}); the edit is refused.`)
    }
  }

  private deny(kind: 'claim' | 'stale' | 'release' | 'check', e: Entry, path: string, reason: string): { deny: string } {
    this.bus.emit({ type: 'deny', kind, agentId: e.id, instance: e.instance, path, reason })
    return { deny: reason }
  }

  // Runs after the tool answered. Reads record the version; only successful writes bump it and notify.
  async after(e: CallInput, p: Pending | undefined, r: After): Promise<void> {
    if (!p) return
    const isWrite = WRITE_TOOLS.has(e.tool)
    const failed = r.deny !== undefined || r.isError === true
    try {
      if (!isWrite) {
        if (!failed) {
          const v = this.versions.recordRead(p.entry.id, p.key, await this.io.read(p.path))
          this.bus.emit({ type: 'read', agentId: p.entry.id, worktree: p.worktree, path: p.path, version: v })
        }
        return
      }
      if (failed) {
        if (p.isNew) this.claims.release(p.worktree, p.path, who(p.entry))
        this.bus.emit({ type: 'write', agentId: p.entry.id, instance: p.entry.instance, worktree: p.worktree, path: p.path, version: this.versions.version(p.key), ok: false })
        return
      }
      const text = await this.io.read(p.path)
      const v = this.versions.recordWrite(p.entry.id, p.entry.instance, p.key, text)
      this.claims.touch(p.worktree, p.path, who(p.entry), this.io.now())
      const peers = this.registry.peers(p.entry).map(x => x.id)
      this.notices.queueChange(peers, p.key, p.path, p.before, p.entry.instance)
      if (p.isNew) this.notices.queueText(peers, `loom notice: ${p.entry.instance} claimed ${p.path}`)
      this.bus.emit({ type: 'write', agentId: p.entry.id, instance: p.entry.instance, worktree: p.worktree, path: p.path, version: v, ok: true })
    } catch (err) {
      this.bus.emit({ type: 'error', where: 'gate.after', message: msg(err) })
    }
  }

  // Notices waiting for this agent, to ride on its next tool result.
  deliver(agentId: string | undefined): string[] {
    return this.notices.flush(this.registry.get(agentId).id, this.versions)
  }

  release(agentId: string | undefined, rawPath: string): { ok: true; text: string } | { ok: false; reason: string } {
    const entry = this.registry.get(agentId)
    const path = resolvePath(entry.worktree, rawPath)
    const r = this.claims.release(entry.worktree, path, who(entry))
    if (!r.ok) {
      this.bus.emit({ type: 'deny', kind: 'release', agentId: entry.id, instance: entry.instance, path, reason: r.reason })
      return { ok: false, reason: 'loom: ' + r.reason }
    }
    this.afterRelease(entry, path, 'released')
    return { ok: true, text: `Released ${path}.` }
  }

  private afterRelease(holder: Entry, path: string, reason: string) {
    this.bus.emit({ type: 'release', worktree: holder.worktree, path, agentId: holder.id, instance: holder.instance, reason })
    this.notices.queueText(this.registry.peers(holder).map(x => x.id), `loom notice: ${holder.instance} ${reason} ${path}`)
  }

  // Holder ended: every claim it still holds goes, and its worktree is told.
  agentEnded(agentId: string): number {
    const held = this.claims.releaseAll(agentId)
    this.registry.markEnded(agentId)
    const entry = this.registry.get(agentId)
    for (const c of held) this.afterRelease(entry, c.path, 'released (agent ended)')
    return held.length
  }

  expireIdle(): number {
    const gone = this.claims.expire(this.io.now(), this.idleMs)
    for (const c of gone) {
      const h = this.registry.get(c.holderId)
      this.bus.emit({ type: 'release', worktree: c.worktree, path: c.path, agentId: c.holderId, instance: c.instance, reason: 'idle' })
      this.notices.queueText(this.registry.live().filter(x => x.worktree === c.worktree && x.id !== h.id).map(x => x.id), `loom notice: claim on ${c.path} by ${c.instance} released (idle)`)
    }
    return gone.length
  }

  async message(senderId: string | undefined, kind: 'announce' | 'direct', t: Target, text: string, send: SendFn) {
    const sender = this.registry.get(senderId)
    const r = await sendMessage({ reg: this.registry, box: this.mailbox, send, now: () => this.io.now() }, sender, kind, t, text)
    this.bus.emit({ type: 'message', kind, fromId: sender.id, from: sender.instance, delivered: r.delivered, failed: r.failed })
    return r
  }
}
