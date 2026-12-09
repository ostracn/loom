import type { Register } from 'claude-code'
import { ROLE_TOOLS } from './role-tools'
import { WRITE_TOOLS, Unversioned, type CallInput } from './gate'
import { isLoomRole, withDigest, withRules } from './rules'
import { formatPost } from './hive'
import { ensureExclude, type GitIo } from './exclude'
import { gate } from './state'
import { fault } from './fault'
import { MAIN } from './registry'
import { paneSpawn, paneStart, register as registerPane } from './pane'

const CLAIMS = { plugin: 'loom', key: 'claims' } as const
const VERSIONS = { plugin: 'loom', key: 'versions' } as const
const TOOLS = ['loom_release', 'loom_post', 'loom_hive', 'loom_fork', 'loom_send', 'loom_inbox'] as const
const CONTRACT = `Loom, when you spawn two or more loom agents whose work connects: first write the shared interface yourself as a small executable contract test in the repo (signatures, event names, payload shapes).
Then spawn all of them in ONE message, each told to keep that test green and not change it, and given its own files; do not read every file first.
When you need all their results before continuing, run them in the foreground: each background hand-back costs an extra turn.`
const listed = new Map<string, string>()

const str = { type: 'string' } as const
const SPECS = [
  { name: 'loom_release', description: 'Release your edit claim on a file so other agents may edit it. Only the holder can release.', inputSchema: { type: 'object', properties: { path: str }, required: ['path'] } },
  {
    name: 'loom_post',
    description:
      'Post to the shared hive: kind plan (before your first tool), idea, finding, question, decision, or reply (with re = the id of the post you answer, e.g. k7f2-12). It goes to every other live agent in any worktree and is kept for the repository. Its id is returned. files lists the paths it concerns.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['plan', 'idea', 'finding', 'question', 'reply', 'decision'] }, text: str, re: str, files: { type: 'array', items: str } },
      required: ['kind', 'text'],
    },
  },
  { name: 'loom_hive', description: 'Read the shared hive: the newest entries, optionally only those matching query text or naming a file.', inputSchema: { type: 'object', properties: { query: str, file: str, limit: { type: 'number' } } } },
  {
    name: 'loom_fork',
    description: 'Hand research or side work to a child agent: a loom role (role, e.g. code-searcher) or, without one, a fork of yourself. It runs under you and gets the rules and hive digest.',
    inputSchema: { type: 'object', properties: { task: str, role: str }, required: ['task'] },
  },
  {
    name: 'loom_send',
    description: 'Message one agent (to: its instance name such as tester#2, or its id) or every live agent of a role, optionally only in one worktree (worktree: a path, or "here").',
    inputSchema: { type: 'object', properties: { text: str, to: str, role: str, worktree: str }, required: ['text'] },
  },
  { name: 'loom_inbox', description: 'Read messages other agents sent you that you have not read yet (all: true for every one).', inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } } },
]

async function readText($: any, p: string): Promise<string | null> {
  let st: any
  try {
    st = await $.fs.stat(p)
  } catch {
    return null
  }
  if (st?.kind !== 'file') return null
  if (typeof st.size === 'number' && st.size > MAX_READ) throw new Unversioned(`file is ${st.size} bytes, over the 4 MiB read limit`)
  try {
    return await $.fs.read(p)
  } catch (err) {
    if (/4 MiB|too large|exceeds/i.test(String(err))) throw new Unversioned('file is over the 4 MiB read limit')
    throw err
  }
}

const MAX_READ = 4 * 1024 * 1024
let logDir: string | undefined
let sessionId: string | undefined

const exists = async ($: any, p: string) => {
  try {
    await $.fs.stat(p)
    return true
  } catch {
    return false
  }
}

const bind = ($: any) => {
  gate.io = { read: p => readText($, p), list: async d => { try { return (await $.fs.list(d)).filter((x: any) => x.kind === 'file').map((x: any) => x.name) } catch { return [] } }, now: () => Date.now(), exists: p => exists($, p) }
  gate.tel.write = (p, t) => $.fs.write(p, t)
  gate.hiveWrite = async (p, t) => void (await $.fs.write(p, t))
  gate.tel.target = () => (logDir && sessionId ? { dir: logDir, sessionId } : undefined)
  gate.tel.debug = s => {
    try {
      $.ui.log(s, { to: 'debug' })
    } catch {}
  }
}

const gitIo = ($: any): GitIo => ({
  read: async p => {
    try {
      return await $.fs.read(p)
    } catch {
      return null
    }
  },
  write: async (p, t) => void (await $.fs.write(p, t)),
  isDir: async p => {
    try {
      return (await $.fs.stat(p))?.kind === 'dir'
    } catch {
      return false
    }
  },
})

async function refresh($: any, agentId?: string, force = false) {
  if (!force && !gate.registry.needsRefresh(agentId, Date.now())) return
  try {
    await gate.syncAgents(await $.agent.list())
  } catch (err) {
    fault('registry.refresh', err)
  }
}

function mirror($: any) {
  void Promise.all([$.state.set(CLAIMS, gate.claims.list()), $.state.set(VERSIONS, gate.versions.rows())]).catch((err: unknown) => fault('state.mirror', err))
}

async function loomTool($: any, e: any, name: string) {
  const id: string | undefined = e.agentId
  await refresh($, id)
  const send = (to: string, text: string) => $.session.send({ to: { agentId: to }, text })
  if (name === 'loom_release') {
    const r = gate.release(id, String(e.path ?? ''))
    mirror($)
    return r.ok ? { result: r.text } : { deny: r.reason }
  }
  if (name === 'loom_inbox') {
    const me = gate.registry.get(id)
    const ms = gate.mailbox.inbox(me.id, e.all === true)
    return { result: ms.length ? ms.map(m => `[${m.kind} from ${m.from}] ${m.text}`).join('\n') : 'No new messages.' }
  }
  if (name === 'loom_hive') {
    await gate.refreshHive()
    const posts = gate.hive.query({ query: e.query ? String(e.query) : undefined, file: e.file ? String(e.file) : undefined, limit: Number(e.limit) || undefined })
    return { result: posts.length ? posts.map(p => formatPost(p)).join('\n') : 'No matching hive entries.' }
  }
  if (name === 'loom_fork') return fork($, id, e)
  if (name === 'loom_post') {
    const files = Array.isArray(e.files) ? e.files.map(String) : typeof e.files === 'string' && e.files ? [e.files] : undefined
    const re = e.re === undefined || e.re === null || e.re === '' ? undefined : String(e.re)
    const r = await gate.post(id, { kind: String(e.kind ?? ''), text: String(e.text ?? ''), re, files }, send)
    return r.ok ? { result: r.text } : { deny: r.reason }
  }
  const text = String(e.text ?? '')
  if (!text) return { deny: 'loom: text is required' }
  const r = await gate.message(id, 'direct', { agent: e.to || undefined, role: e.role || undefined, worktree: e.worktree || undefined }, text, send)
  return { result: r.text }
}

// A teammate cannot fork under itself: the host's refusal, thrown or returned as a deny string, says so.
export const isTeammateRefusal = (reason: string) => /teammate/i.test(reason)

// A child under the caller: a roster role, or a fork of the caller. The engine's refusal (nesting depth included) comes back as the denial.
async function fork($: any, id: string | undefined, e: any) {
  const task = String(e.task ?? '').trim()
  if (!task) return { deny: 'loom: task is required' }
  const role = String(e.role ?? '').trim().replace(/^loom:/, '')
  if (role && !/^[a-z0-9][a-z0-9-]*$/.test(role)) return { deny: `loom: unknown role name "${role}"` }
  let r: any
  let retried = false
  const me = gate.registry.get(id)
  const spawn = async (parentAgentId: string | undefined, type: string, p: string) => {
    try {
      const x = await $.agent.spawn({ prompt: p, description: ('loom fork: ' + task).slice(0, 60), subagentType: type, ...(parentAgentId ? { parentAgentId } : {}) })
      return { x, why: x?.deny ? String(x.deny) : !x ? 'the host answered nothing' : '' }
    } catch (err) {
      return { x: undefined, why: err instanceof Error ? err.message : String(err) }
    }
  }
  {
    // The spawn hook adds the same blocks, once (both carry a mark); done here too so the child has them wherever the host runs that hook.
    await gate.refreshHive()
    const digest = gate.hive.digest()
    const prompt = role ? withRules(task, 'loom:' + role, digest) : gate.registry.get(id).isLoom ? withDigest(task, digest) : task
    const first = await spawn(id, role ? 'loom:' + role : 'fork', prompt)
    r = first.x
    if (first.why) {
      // A teammate cannot fork under itself: let the host own the child at top level and keep the loom tree link ourselves.
      if (!id || !me.isLoom || !isTeammateRefusal(first.why)) return { deny: `loom: could not fork: ${first.why}` }
      const type = 'loom:' + me.role
      const again = await spawn(undefined, type, withRules(task, type, digest))
      if (again.why) return { deny: `loom: could not fork: ${first.why}; retry without a parent: ${again.why}` }
      r = again.x
      retried = true
    }
  }
  if (r.agentId && (retried || !gate.registry.knows(r.agentId))) {
    const parent = gate.registry.get(id)
    await gate.noteSpawn({ id: r.agentId, type: retried ? 'loom:' + me.role : role ? 'loom:' + role : 'fork', status: 'running', cwd: parent.cwd, model: r.model, parentId: id, loom: !!role || parent.isLoom })
  }
  if (r.agentId) await gate.autoPlan(r.agentId, 'fork', task)
  const child = r.agentId ? `${gate.registry.get(r.agentId).instance} (${r.agentId})` : 'a child'
  return { result: `Forked ${child} under ${gate.registry.get(id).instance}. ${retried ? 'The host owns it, so its report goes to main, which relays; its findings go to the hive.' : 'Its report comes back to you; its findings go to the hive.'}` }
}

// The one place a tool call is counted: loom's own tools, denials and the fail-closed fallback all pass through it.
function counted(call: CallInput, t0: number, r: any) {
  try {
    gate.bus.emit({ type: 'tool', agentId: gate.registry.get(call.agentId).id, tool: call.tool, ms: Date.now() - t0, isError: r?.isError === true, denied: r?.deny !== undefined })
  } catch {}
  return r
}

export const register: Register = (on, options) => {
  registerPane(on, options)
  on('session.start', async ($: any, e: any, next: any) => {
    bind($)
    try {
      await gate.setMain(e.cwd)
      await gate.openHive(await $.session.id())
      gate.tel.metrics.startedAt = Date.now()
      for (const spec of SPECS) {
        const r = await $.tool.register({ ...spec, isDeferred: false })
        listed.set(r.tool, spec.name)
      }
      if (gate.claims.list().length === 0) {
        gate.claims.load((await $.state.get(CLAIMS)).value ?? [])
        gate.versions.load((await $.state.get(VERSIONS)).value ?? [])
      }
      await paneStart($)
      logDir = gate.registry.get(undefined).worktree + '/.loom/logs'
      sessionId = await $.session.id()
      await ensureExclude(gitIo($), logDir.replace(/\/\.loom\/logs$/, ''))
      $.clock.every(5000, () => {
        bind($)
        if (gate.expireIdle()) mirror($)
        void gate.refreshHive()
        void gate.tel.tick()
      })
    } catch (err) {
      fault('session.start', err)
    }
    return next(e)
  })

  // The event names no agent; a teammate or analysis render is not main's own prompt, so those get nothing.
  on('prompt.compose', async ($: any, e: any, next: any) => {
    const r = await next(e)
    if (e.traits?.some((t: string) => t === 'teammate' || t === 'analysis' || t === 'bare')) return r
    return { ...r, sections: [...r.sections, { id: 'loom:contract-first', scope: 'session', text: CONTRACT }] }
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('prompt.compose', next.error)
    return next(e)
  })

  // Main and other agents never need loom's tools, and a loom role is offered only its role's set plus loom's (the roles carry no tools frontmatter).
  on('tool.offer', (_: any, e: any, next: any) => {
    const loomTool = typeof e.tool === 'string' && e.tool.startsWith('mcp__loom__')
    if (!isLoomRole(e.subagentType)) return loomTool ? { isOffered: false } : next(e)
    const own = ROLE_TOOLS[e.subagentType.slice('loom:'.length)]
    return !own || loomTool || own.includes(e.tool) ? next(e) : { isOffered: false }
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('tool.offer', next.error)
    return next(e)
  })

  on('tool.call', async ($: any, e: any, next: any) => {
    bind($)
    const call = e as CallInput
    const t0 = Date.now()
    const name = listed.get(e.tool) ?? (TOOLS.find(t => e.tool === 'mcp__loom__' + t))
    if (name) return counted(call, t0, await loomTool($, e, name))
    if (WRITE_TOOLS.has(call.tool) || call.tool === 'Read' || (call.agentId !== undefined && !gate.registry.knows(call.agentId))) await refresh($, call.agentId)
    const v = await gate.before(call)
    if ('deny' in v) return counted(call, t0, { deny: v.deny })
    const t1 = Date.now()
    const r = await next(e)
    counted(call, t1, r)
    await gate.after(call, v.pending, r)
    await gate.contract(call, r)
    if (v.pending) mirror($)
    const ctx = gate.deliver(call.agentId)
    return ctx.length && r.deny === undefined ? { ...r, context: [...(r.context ?? []), ...ctx] } : r
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('tool.call', next.error)
    if (next.called || !WRITE_TOOLS.has(e.tool)) return next(e)
    return counted(e, Date.now(), { deny: 'loom could not verify the claim (loom failed); the edit is refused.' })
  })

  on('agent.report', async ($: any, e: any, next: any) => {
    try {
      if (gate.agentEnded(e.agentId, e.status)) mirror($)
      gate.tel.report(e.agentId, e.status)
    } catch (err) {
      fault('agent.report', err)
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('agent.report', next.error)
    return next(e)
  })

  on('agent.spawn', async ($: any, e: any, next: any) => {
    const isFork = e.fork === true || e.subagentType === 'fork'
    const forkOfLoom = isFork && !e.resume && e.parentAgentId !== undefined && gate.registry.get(e.parentAgentId).isLoom
    await gate.refreshHive()
    const prompt = e.resume ? e.prompt : isFork ? (forkOfLoom ? withDigest(e.prompt, gate.hive.digest()) : e.prompt) : withRules(e.prompt, e.subagentType, gate.hive.digest())
    const r = await next(prompt === e.prompt ? e : { ...e, prompt })
    try {
      if (r?.agentId && !r.deny) {
        bind($)
        const parent = gate.registry.get(e.parentAgentId)
        await gate.noteSpawn({ id: r.agentId, type: e.subagentType, status: 'running', cwd: e.cwd ?? parent.cwd, model: r.model, parentId: e.parentAgentId, loom: isLoomRole(e.subagentType) || forkOfLoom })
        if (!e.resume) await gate.autoPlan(r.agentId, e.description, e.prompt)
        paneSpawn($, e, r.agentId)
      }
    } catch (err) {
      fault('agent.spawn', err)
    }
    return r
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('agent.spawn', next.error)
    return next(e)
  })

  on('turn.complete', async ($: any, e: any, next: any) => {
    try {
      bind($)
      await refresh($, e.agentId, true)
      if (e.agentId === undefined) gate.tel.session(await $.session.usage())
      gate.tel.turn(e)
    } catch (err) {
      fault('turn.complete', err)
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('turn.complete', next.error)
    return next(e)
  })

  on('turn.step', async function* ($: any, e: any, next: any) {
    gate.tel.step(e.agentId)
    return yield* next(e)
  })

  on('classic.StopFailure', async ($: any, e: any, next: any) => {
    gate.tel.apiError(e.agent_id, e.error)
    return next(e)
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('classic.StopFailure', next.error)
    return next(e)
  })

  on('session.compact', async ($: any, e: any, next: any) => {
    const r = await next(e)
    if (e.trigger !== 'precompute' && !r?.skip) gate.tel.compaction(e.agentId, e.trigger)
    return r
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('session.compact', next.error)
    return next(e)
  })

  const isProtocol = (t: unknown) => {
    try {
      const j = JSON.parse(String(t))
      return !!j && typeof j === 'object' && typeof j.type === 'string'
    } catch {
      return false
    }
  }

  // A message from a peer to the main conversation: shown in the Mailbox, and still delivered to main.
  on('session.receive', async ($: any, e: any, next: any) => {
    try {
      if (e.agentId === undefined && e.origin?.kind === 'peer' && e.origin.plugin !== 'loom' && !isProtocol(e.text)) {
        const from = String(e.origin.teammate ?? e.origin.plugin ?? 'peer')
        gate.mailbox.add({ at: Date.now(), kind: 'direct', fromId: from, from, text: String(e.text), to: [MAIN] })
      }
    } catch (err) {
      bind($)
      fault('session.receive', err)
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('session.receive', next.error)
    return next(e)
  })

  on('session.end', async ($: any, e: any, next: any) => {
    try {
      bind($)
      gate.tel.session(await $.session.usage())
      await gate.tel.end(e.reason)
    } catch (err) {
      fault('session.end', err)
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => {
    bind($)
    fault('session.end', next.error)
    return next(e)
  })
}
