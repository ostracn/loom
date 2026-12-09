import { Bus } from './bus'
import { ClaimTable, type Who } from './claims'
import { Hive, KINDS, type Kind, type Post } from './hive'
import { Mailbox, sendMessage, type SendFn, type Target } from './messaging'
import { planFrom } from './rules'
import { NoticeQueue } from './notices'
import { resolvePath } from './paths'
import { AgentRegistry, MAIN, type AgentLite, type Entry } from './registry'
import { Telemetry } from './telemetry'
import { VersionTable, vkey } from './versions'
import { mainWorktree, RootFinder } from './worktree'

export const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
export const DEFAULT_IDLE_MS = 120_000

export type GateIo = { read(path: string): Promise<string | null>; list(dir: string): Promise<string[]>; now(): number; exists(path: string): Promise<boolean> }

// Thrown by GateIo.read for a file $.fs cannot read whole (over its 4 MiB limit): the edit goes ahead, unversioned.
export class Unversioned extends Error {
  constructor(public reason: string) {
    super(reason)
  }
}
export type CallInput = { tool: string; agentId?: string; file_path?: string; notebook_path?: string; [k: string]: unknown }
export type Pending = { entry: Entry; worktree: string; path: string; key: string; isNew: boolean; before: number; unversioned?: boolean }
export type Verdict = { deny: string } | { pending?: Pending }
export type After = { deny?: unknown; isError?: unknown }

const who = (e: Entry): Who => ({ id: e.id, role: e.role, instance: e.instance })
const MAX_POST = 2000
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err))

export class Gate {
  readonly bus = new Bus()
  readonly claims = new ClaimTable()
  private readonly shared = new Set<string>()
  readonly versions = new VersionTable()
  readonly registry = new AgentRegistry()
  readonly notices = new NoticeQueue()
  readonly mailbox = new Mailbox()
  readonly roots = new RootFinder(p => this.io.exists(p))
  readonly tel: Telemetry
  readonly hive = new Hive()
  hiveDir: string | undefined
  hivePath: string | undefined
  private hiveLegacy: string | undefined
  hiveWrite: (path: string, text: string) => Promise<void> = async () => {}
  private hiveWrites: Promise<void> = Promise.resolve()
  idleMs = DEFAULT_IDLE_MS

  constructor(public io: GateIo, opts: { maxBytes?: number; minMs?: number } = {}) {
    this.tel = new Telemetry({ bus: this.bus, registry: this.registry, now: () => this.io.now() }, opts)
  }

  async setMain(cwd: string): Promise<void> {
    this.registry.setMain(cwd, this.io.now(), await this.roots.root(cwd))
  }

  // The hive lives in the main worktree, so every worktree of the repository shares it. This session writes only its own file there.
  async openHive(sessionId: string): Promise<void> {
    const root = await mainWorktree(this.registry.get(undefined).worktree, p => this.io.read(p))
    this.hiveDir = root + '/.loom/hive'
    this.hivePath = this.hiveDir + '/' + (sessionId.replace(/[^\w-]/g, '') || 'anon') + '.jsonl'
    this.hiveLegacy = root + '/.loom/hive.jsonl'
    this.hive.setSession(sessionId)
    try {
      this.hive.load(await this.io.read(this.hivePath), await this.peerTexts())
    } catch (err) {
      this.bus.emit({ type: 'error', where: 'hive.load', message: msg(err) })
    }
  }

  // Every other source's text: the other sessions' files and the old single file. An unreadable one is skipped.
  private async peerTexts(): Promise<(string | null)[]> {
    const dir = this.hiveDir
    if (!dir) return []
    const names = (await this.io.list(dir)).filter(n => n.endsWith('.jsonl') && dir + '/' + n !== this.hivePath)
    return Promise.all([...names.map(n => dir + '/' + n), this.hiveLegacy!].map(p => this.io.read(p).catch(() => null)))
  }

  // Re-read the other sessions' posts; called when the digest or a read needs them fresh.
  async refreshHive(): Promise<void> {
    if (!this.hiveDir) return
    try {
      this.hive.refresh(await this.peerTexts())
    } catch (err) {
      this.bus.emit({ type: 'error', where: 'hive.read', message: msg(err) })
    }
  }

  private saveHive(): Promise<void> {
    const path = this.hivePath
    if (!path) return Promise.resolve()
    const text = this.hive.serialize()
    this.hiveWrites = this.hiveWrites.then(() => this.hiveWrite(path, text)).catch(err => this.bus.emit({ type: 'error', where: 'hive.write', message: msg(err) }))
    return this.hiveWrites
  }

  // Agents as the engine lists them, each cwd lifted to its worktree root.
  async syncAgents(list: readonly AgentLite[]): Promise<void> {
    const withRoot = await Promise.all(list.map(async a => (a.cwd ? { ...a, root: await this.roots.root(a.cwd) } : a)))
    this.registry.update(withRoot, this.io.now())
    this.tel.sample(withRoot)
  }

  async noteSpawn(a: AgentLite): Promise<void> {
    const lite = a.cwd ? { ...a, root: await this.roots.root(a.cwd) } : a
    this.registry.add(lite, this.io.now())
    this.tel.sample([lite])
    this.tel.spawned(!!a.parentId && a.parentId !== MAIN)
  }

  // Posts a spawned loom agent's plan for it, so the gate never has to refuse it. Once per agent; a failure leaves the gate as the fallback.
  async autoPlan(id: string, description: string | undefined, prompt: string): Promise<string | undefined> {
    if (!this.registry.get(id).isLoom || this.hive.planned.has(id)) return undefined
    try {
      const { text, files } = planFrom(description, prompt)
      const r = await this.post(id, { kind: 'plan', text, files }, async () => ({ isDelivered: true }))
      return r.ok ? r.post.id : undefined
    } catch {
      return undefined
    }
  }

  // Main wrote a contract test before any loom agent is live: post its path as a decision so the digest carries it.
  async contract(e: CallInput, r: After): Promise<void> {
    const raw = e.file_path
    if (e.agentId !== undefined || !WRITE_TOOLS.has(e.tool) || typeof raw !== 'string' || r.deny !== undefined || r.isError === true) return
    if (!/(^|[\\/])tests?[\\/]contract[^\\/]*$|\.contract\.test\.[^\\/]+$/.test(raw) || this.registry.live().some(x => x.id !== MAIN && x.isLoom)) return
    try {
      await this.post(undefined, { kind: 'decision', text: `Shared interface: ${raw}. Keep it green; do not change it.`, files: [raw] }, async () => ({ isDelivered: true }))
    } catch {}
  }

  // The claim and version key use the worktree that holds the file, which is not the agent's own when it edits across worktrees.
  private async target(e: CallInput) {
    const entry = this.registry.get(e.agentId)
    const raw = e.tool === 'NotebookEdit' ? e.notebook_path ?? e.file_path : e.file_path ?? e.notebook_path
    if (typeof raw !== 'string' || !raw) return undefined
    const path = resolvePath(entry.cwd, raw)
    const worktree = path.startsWith(entry.worktree + '/') ? entry.worktree : await this.roots.root(path.slice(0, Math.max(path.lastIndexOf('/'), 0)) || '/')
    return { entry, worktree, path, key: vkey(worktree, path) }
  }

  // Runs before the tool. A write claims first (synchronous, before any await), then reads the file: no other loom write
  // can be in flight on it, so a hash that moved is a real outside change. Fails closed.
  async before(e: CallInput): Promise<Verdict> {
    const me = this.registry.get(e.agentId)
    if (me.isLoom && !e.tool.startsWith('mcp__loom__') && !this.hive.planned.has(me.id))
      return this.deny('plan', me, '', 'loom: post your plan first: loom_post kind=plan text=<what you will do> files=[the files you will touch]. Other tools are refused until you have, so your peers can object or build on it.')
    const isWrite = WRITE_TOOLS.has(e.tool)
    if (!isWrite && e.tool !== 'Read') return {}
    const t = await this.target(e)
    if (!t) return {}
    if (!isWrite) return { pending: { ...t, isNew: false, before: 0 } }
    const now = this.io.now()
    const got = this.claims.acquire(t.worktree, t.path, who(t.entry), now)
    const isNew = got.ok && got.isNew
    if (!got.ok) this.noteShared(t.entry, got.claim, t.path, t.key)
    const undo = () => {
      if (isNew) this.claims.release(t.worktree, t.path, who(t.entry))
    }
    try {
      let text: string | null = null
      let unversioned = false
      // The holder's write may be in flight: its half-done text is not an outside change, so a shared write skips the read.
      const inFlight = !got.ok && this.versions.has(t.key)
      try {
        if (!inFlight) text = await this.io.read(t.path)
      } catch (err) {
        if (!(err instanceof Unversioned)) throw err
        unversioned = true
        this.bus.emit({ type: 'unversioned', agentId: t.entry.id, worktree: t.worktree, path: t.path, reason: err.reason })
      }
      let before = 0
      if (!unversioned) {
        let verNo = this.versions.version(t.key)
        if (!inFlight) {
          const { entry: ver, isOutside } = this.versions.observe(t.key, text)
          verNo = ver.version
          if (isOutside) this.bus.emit({ type: 'outside-change', worktree: t.worktree, path: t.path, version: verNo })
        }
        const stale = this.versions.checkStale(t.entry.id, t.key)
        if (stale && e.tool !== 'Write') {
          this.notices.queueText([t.entry.id], `loom notice: ${t.path} changed since you read it (v${stale.seen} -> v${stale.current}, by ${stale.lastWriter}); your edit went through on its anchor.`)
        } else if (stale) {
          undo()
          return this.deny(
            'stale',
            t.entry,
            t.path,
            `loom: ${t.path} changed since you read it: you saw v${stale.seen}, it is now v${stale.current} (last change by ${stale.lastWriter}). Changes v${stale.seen} to v${stale.current}:\n${stale.diff}\nRead the file again before editing it.`,
          )
        }
        before = verNo
      }
      if (isNew) this.bus.emit({ type: 'claim', worktree: t.worktree, path: t.path, agentId: t.entry.id, instance: t.entry.instance })
      return { pending: { ...t, isNew, before, unversioned } }
    } catch (err) {
      undo()
      this.bus.emit({ type: 'error', where: 'gate.before', message: msg(err) })
      return this.deny('check', t.entry, t.path, `loom could not verify the claim on ${t.path} (${msg(err)}); the edit is refused.`)
    }
  }

  // Claims are advisory: a second writer proceeds, and each side hears of the other once per file.
  private noteShared(writer: Entry, holder: { holderId: string; instance: string }, path: string, key: string): void {
    const k = writer.id + '|' + key
    if (this.shared.has(k)) return
    this.shared.add(k)
    this.notices.queueText([writer.id], `loom notice: ${holder.instance} also edits ${path}; re-read it before each edit.`)
    this.notices.queueText([holder.holderId], `loom notice: ${writer.instance} is also editing ${path}`)
  }

  private deny(kind: 'claim' | 'stale' | 'release' | 'check' | 'plan', e: Entry, path: string, reason: string): { deny: string } {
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
        if (failed) return
        const holder = this.claims.holder(p.worktree, p.path)
        let v: number
        // Another agent's write may be in flight: its text is not an outside change, so record the version without reading.
        if (holder && holder.holderId !== p.entry.id && this.versions.has(p.key)) v = this.versions.markSeen(p.entry.id, p.key)
        else {
          try {
            v = this.versions.recordRead(p.entry.id, p.key, await this.io.read(p.path))
          } catch (err) {
            if (!(err instanceof Unversioned)) throw err
            this.bus.emit({ type: 'unversioned', agentId: p.entry.id, worktree: p.worktree, path: p.path, reason: err.reason })
            return
          }
        }
        this.bus.emit({ type: 'read', agentId: p.entry.id, worktree: p.worktree, path: p.path, version: v })
        return
      }
      if (failed) {
        if (p.isNew) this.claims.release(p.worktree, p.path, who(p.entry))
        this.bus.emit({ type: 'write', agentId: p.entry.id, instance: p.entry.instance, worktree: p.worktree, path: p.path, version: this.versions.version(p.key), ok: false })
        return
      }
      const peers = this.inTree(p.worktree, p.entry.id)
      await this.noteCrossTree(p.entry, p.worktree, p.path)
      this.claims.touch(p.worktree, p.path, who(p.entry), this.io.now())
      if (p.isNew) this.notices.queueText(peers, `loom notice: ${p.entry.instance} claimed ${p.path}`)
      if (p.unversioned) {
        this.notices.queueText(peers, `loom notice: ${p.entry.instance} changed ${p.path} (too large to version; re-read it)`)
        this.bus.emit({ type: 'write', agentId: p.entry.id, instance: p.entry.instance, worktree: p.worktree, path: p.path, version: 0, ok: true })
        return
      }
      let text: string | null
      try {
        text = await this.io.read(p.path)
      } catch (err) {
        if (!(err instanceof Unversioned)) throw err
        this.bus.emit({ type: 'unversioned', agentId: p.entry.id, worktree: p.worktree, path: p.path, reason: err.reason })
        this.notices.queueText(peers, `loom notice: ${p.entry.instance} changed ${p.path} (too large to version; re-read it)`)
        return
      }
      const v = this.versions.recordWrite(p.entry.id, p.entry.instance, p.key, text)
      this.notices.queueChange(peers, p.key, p.path, p.before, p.entry.instance)
      this.bus.emit({ type: 'write', agentId: p.entry.id, instance: p.entry.instance, worktree: p.worktree, path: p.path, version: v, ok: true })
    } catch (err) {
      this.bus.emit({ type: 'error', where: 'gate.after', message: msg(err) })
    }
  }

  // Notices waiting for this agent, to ride on its next tool result.
  deliver(agentId: string | undefined): string[] {
    return this.notices.flush(this.registry.get(agentId).id, this.versions)
  }

  private mains = new Map<string, Promise<string>>()
  private mainOf(root: string): Promise<string> {
    let m = this.mains.get(root)
    if (!m) this.mains.set(root, (m = mainWorktree(root, p => this.io.read(p))))
    return m
  }

  // Same file in another worktree of the repo: the copies are separate, so no deny, only a one-time notice each way.
  private async noteCrossTree(writer: Entry, worktree: string, path: string): Promise<void> {
    const rel = path.slice(worktree.length + 1)
    const live = this.registry.live()
    const main = await this.mainOf(worktree)
    for (const c of this.claims.list()) {
      if (c.worktree === worktree || c.holderId === writer.id || c.path.slice(c.worktree.length + 1) !== rel) continue
      const holder = live.find(x => x.id === c.holderId)
      if (!holder || (await this.mainOf(c.worktree)) !== main) continue
      const k = `xwt\0${writer.id}\0${holder.id}\0${rel}`
      if (this.shared.has(k)) continue
      this.shared.add(k)
      const base = (w: string) => w.slice(w.lastIndexOf('/') + 1)
      this.notices.queueText([writer.id], `loom notice: ${holder.instance} also edits ${rel} in worktree ${base(c.worktree)}; the copies will need merging.`)
      this.notices.queueText([holder.id], `loom notice: ${writer.instance} edited ${rel} in worktree ${base(worktree)}; the copies will need merging.`)
    }
  }

  private inTree(worktree: string, exceptId: string): string[] {
    return this.registry.live().filter(x => x.worktree === worktree && x.id !== exceptId).map(x => x.id)
  }

  release(agentId: string | undefined, rawPath: string): { ok: true; text: string } | { ok: false; reason: string } {
    const entry = this.registry.get(agentId)
    const path = resolvePath(entry.cwd, rawPath)
    const worktree = this.claims.list().find(c => c.path === path)?.worktree ?? entry.worktree
    const r = this.claims.release(worktree, path, who(entry))
    if (!r.ok) {
      this.bus.emit({ type: 'deny', kind: 'release', agentId: entry.id, instance: entry.instance, path, reason: r.reason })
      return { ok: false, reason: 'loom: ' + r.reason }
    }
    this.afterRelease(entry, worktree, path, 'released')
    return { ok: true, text: `Released ${path}.` }
  }

  private afterRelease(holder: Entry, worktree: string, path: string, reason: string) {
    this.bus.emit({ type: 'release', worktree, path, agentId: holder.id, instance: holder.instance, reason })
    this.notices.queueText(this.inTree(worktree, holder.id), `loom notice: ${holder.instance} ${reason} ${path}`)
  }

  // Holder ended: every claim it still holds goes, and its worktree is told.
  agentEnded(agentId: string, status?: string): number {
    const held = this.claims.releaseAll(agentId)
    this.registry.markEnded(agentId, status)
    const entry = this.registry.get(agentId)
    for (const c of held) this.afterRelease(entry, c.worktree, c.path, 'released (agent ended)')
    return held.length
  }

  expireIdle(): number {
    const gone = this.claims.expire(this.io.now(), this.idleMs)
    for (const c of gone) {
      const h = this.registry.get(c.holderId)
      this.bus.emit({ type: 'release', worktree: c.worktree, path: c.path, agentId: c.holderId, instance: c.instance, reason: 'idle' })
      this.notices.queueText(this.inTree(c.worktree, h.id), `loom notice: claim on ${c.path} by ${c.instance} released (idle)`)
    }
    return gone.length
  }

  async message(senderId: string | undefined, kind: 'post' | 'direct', t: Target, text: string, send: SendFn, body?: (to: Entry) => string) {
    const sender = this.registry.get(senderId)
    const r = await sendMessage({ reg: this.registry, box: this.mailbox, send, now: () => this.io.now() }, sender, kind, t, text, body)
    this.bus.emit({ type: 'message', kind, fromId: sender.id, from: sender.instance, delivered: r.delivered, toIds: r.toIds, failed: r.failed })
    return r
  }

  // A post that wakes nobody: a notice on each other live teammate's next tool result (any worktree), and a Mailbox record.
  private notify(sender: Entry, line: string, body: (to: Entry) => string) {
    const peers = this.registry.live().filter(x => x.id !== sender.id && x.id !== MAIN)
    for (const x of peers) this.notices.queueText([x.id], body(x))
    this.mailbox.add({ at: this.io.now(), kind: 'post', fromId: sender.id, from: sender.instance, text: line, to: [...peers.map(x => x.id), ...(sender.id === MAIN ? [] : [MAIN])] })
    return { text: `Queued as a notice for ${peers.length}: ${peers.map(x => x.instance).join(', ') || 'nobody'}.` }
  }

  // A hive post: stored, saved. Only a question is sent (wakes its recipients); every other kind rides on peers' next tool result.
  // A reply is marked for the author of the post it answers. Main gets decisions, questions and replies to its own posts as a notice.
  async post(senderId: string | undefined, a: { kind: string; text: string; re?: string | number; files?: string[] }, send: SendFn): Promise<{ ok: true; text: string; post: Post } | { ok: false; reason: string }> {
    const sender = this.registry.get(senderId)
    const kind = a.kind as Kind
    if (!KINDS.includes(kind)) return { ok: false, reason: `loom_post: kind must be one of ${KINDS.join(', ')}` }
    const text = String(a.text ?? '').trim().slice(0, MAX_POST)
    if (!text) return { ok: false, reason: 'loom_post: text is required' }
    const re = a.re === undefined || a.re === null || String(a.re).trim() === '' ? undefined : String(a.re).trim().replace(/^#/, '')
    let parent = re === undefined ? undefined : this.hive.get(re)
    if (re !== undefined && !parent) {
      await this.refreshHive()
      parent = this.hive.get(re)
    }
    if (re !== undefined && !parent) return { ok: false, reason: `loom_post: no hive post #${re} (loom_hive lists them)` }
    if (kind === 'reply' && re === undefined) return { ok: false, reason: 'loom_post: a reply needs re=<id of the post it answers>' }
    const files = (a.files ?? []).map(f => String(f).trim()).filter(Boolean).slice(0, 20)
    const now = this.io.now()
    const p = this.hive.add({ at: now, from: sender.instance, role: sender.role, kind, text, ...(re !== undefined ? { re } : {}), ...(files.length ? { files } : {}) })
    this.hive.authors.set(p.id, sender.id)
    if (kind === 'plan') this.hive.planned.add(sender.id)
    const authorId = parent ? this.hive.authors.get(parent.id) : undefined
    let replyMs: number | undefined
    if (parent && authorId !== sender.id && !this.hive.replied.has(parent.id)) {
      this.hive.replied.add(parent.id)
      replyMs = Math.max(0, now - parent.at)
    }
    const label = (to: Entry) => (re === undefined ? kind : to.id === authorId ? `reply to your post #${re}` : `reply to #${re}`)
    const wakes = kind === 'question'
    const body = (to: Entry) => `[loom hive #${p.id} ${label(to)} from ${sender.instance}] ${text}${files.length ? ` (files: ${files.join(', ')})` : ''}${wakes ? `  reply: loom_post kind=reply re=${p.id}` : ''}`
    this.bus.emit({ type: 'post', postId: p.id, kind, fromId: sender.id, role: sender.role, re, files: files.length, replyMs })
    const line = `#${p.id} ${kind}${re !== undefined ? ` re #${re}` : ''}: ${text}`
    const [r] = await Promise.all([wakes ? this.message(senderId, 'post', {}, line, send, body) : this.notify(sender, line, body), this.saveHive()])
    if (sender.id !== MAIN && (kind === 'decision' || kind === 'question' || (authorId === MAIN && re !== undefined))) this.notices.queueText([MAIN], body(this.registry.get(MAIN)))
    return { ok: true, text: `Posted #${p.id} (${kind}). ${r.text}`, post: p }
  }
}
