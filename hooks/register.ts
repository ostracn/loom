import type { Register } from 'claude-code'
import { WRITE_TOOLS, Unversioned, type CallInput } from './gate'
import { withRules } from './rules'
import { ensureExclude, type GitIo } from './exclude'
import { gate } from './state'
import { fault } from './fault'
import { MAIN } from './registry'
import { paneSpawn, paneStart, register as registerPane } from './pane'

const CLAIMS = { plugin: 'loom', key: 'claims' } as const
const VERSIONS = { plugin: 'loom', key: 'versions' } as const
const TOOLS = ['loom_release', 'loom_announce', 'loom_send', 'loom_inbox'] as const
const listed = new Map<string, string>()

const str = { type: 'string' } as const
const SPECS = [
  { name: 'loom_release', description: 'Release your edit claim on a file so other agents may edit it. Only the holder can release.', inputSchema: { type: 'object', properties: { path: str }, required: ['path'] } },
  { name: 'loom_announce', description: 'Post a finding or question to every other live agent in this session, in any worktree.', inputSchema: { type: 'object', properties: { text: str }, required: ['text'] } },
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
  gate.io = { read: p => readText($, p), now: () => Date.now(), exists: p => exists($, p) }
  gate.tel.write = (p, t) => $.fs.write(p, t)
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
  const text = String(e.text ?? '')
  if (!text) return { deny: 'loom: text is required' }
  const r =
    name === 'loom_announce'
      ? await gate.message(id, 'announce', {}, text, send)
      : await gate.message(id, 'direct', { agent: e.to || undefined, role: e.role || undefined, worktree: e.worktree || undefined }, text, send)
  return { result: r.text }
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
        void gate.tel.tick()
      })
    } catch (err) {
      fault('session.start', err)
    }
    return next(e)
  })

  on('tool.call', async ($: any, e: any, next: any) => {
    bind($)
    const call = e as CallInput
    const t0 = Date.now()
    const name = listed.get(e.tool) ?? (TOOLS.find(t => e.tool === 'mcp__loom__' + t))
    if (name) return counted(call, t0, await loomTool($, e, name))
    if (WRITE_TOOLS.has(call.tool) || call.tool === 'Read') await refresh($, call.agentId)
    const v = await gate.before(call)
    if ('deny' in v) return counted(call, t0, { deny: v.deny })
    const t1 = Date.now()
    const r = await next(e)
    counted(call, t1, r)
    await gate.after(call, v.pending, r)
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
    const prompt = e.resume || e.fork ? e.prompt : withRules(e.prompt, e.subagentType)
    const r = await next(prompt === e.prompt ? e : { ...e, prompt })
    try {
      if (r?.agentId && !r.deny) {
        bind($)
        const parent = gate.registry.get(e.parentAgentId)
        await gate.noteSpawn({ id: r.agentId, type: e.subagentType, status: 'running', cwd: e.cwd ?? parent.cwd, model: r.model })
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
