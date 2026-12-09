import type { Register } from 'claude-code'
import { WRITE_TOOLS, type CallInput } from './gate'
import { ensureExclude, type GitIo } from './exclude'
import { gate } from './state'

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
  return await $.fs.read(p)
}

const bind = ($: any) => {
  gate.io = { read: p => readText($, p), now: () => Date.now() }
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

async function refresh($: any, agentId?: string) {
  if (!gate.registry.needsRefresh(agentId, Date.now())) return
  try {
    gate.registry.update(await $.agent.list(), Date.now())
  } catch (err) {
    gate.bus.emit({ type: 'error', where: 'registry.refresh', message: String(err) })
  }
}

function mirror($: any) {
  void Promise.all([$.state.set(CLAIMS, gate.claims.list()), $.state.set(VERSIONS, gate.versions.rows())]).catch((err: unknown) =>
    gate.bus.emit({ type: 'error', where: 'state.mirror', message: String(err) }),
  )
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

export const register: Register = on => {
  on('session.start', async ($: any, e: any, next: any) => {
    bind($)
    gate.registry.setMain(e.cwd, Date.now())
    try {
      for (const spec of SPECS) {
        const r = await $.tool.register({ ...spec, isDeferred: false })
        listed.set(r.tool, spec.name)
      }
      if (gate.claims.list().length === 0) {
        gate.claims.load((await $.state.get(CLAIMS)).value ?? [])
        gate.versions.load((await $.state.get(VERSIONS)).value ?? [])
      }
      await ensureExclude(gitIo($), e.cwd)
      $.clock.every(5000, () => {
        bind($)
        if (gate.expireIdle()) mirror($)
      })
    } catch (err) {
      gate.bus.emit({ type: 'error', where: 'session.start', message: String(err) })
      $.ui.log('loom: session.start failed ' + String(err), { to: 'debug' })
    }
    return next(e)
  })

  on('tool.call', async ($: any, e: any, next: any) => {
    bind($)
    const name = listed.get(e.tool) ?? (TOOLS.find(t => e.tool === 'mcp__loom__' + t))
    if (name) return loomTool($, e, name)
    const call = e as CallInput
    if (WRITE_TOOLS.has(call.tool) || call.tool === 'Read') await refresh($, call.agentId)
    const v = await gate.before(call)
    if ('deny' in v) return { deny: v.deny }
    const r = await next(e)
    await gate.after(call, v.pending, r)
    if (v.pending) mirror($)
    const ctx = gate.deliver(call.agentId)
    return ctx.length && r.deny === undefined ? { ...r, context: [...(r.context ?? []), ...ctx] } : r
  }).catch(($: any, e: any, next: any) =>
    next.called || !WRITE_TOOLS.has(e.tool) ? next(e) : { deny: 'loom could not verify the claim (loom failed); the edit is refused.' },
  )

  on('agent.report', async ($: any, e: any, next: any) => {
    try {
      if (gate.agentEnded(e.agentId)) mirror($)
    } catch (err) {
      gate.bus.emit({ type: 'error', where: 'agent.report', message: String(err) })
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => next(e))
}
