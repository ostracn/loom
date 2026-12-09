import { expect, test } from 'claude-code/testing'
import { agent, call, sim, X } from './helpers'

const base = (on: any) => {
  on('ui.log', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined as any }))
  on('session.id', () => ({ value: 'S1' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', (_: any, e: any) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: <any>[] }))
}
const compose = (traits: string[]) => ({ model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits }) as any

test('prompt.compose: main gets the contract-first section, a teammate render does not', async ($, on) => {
  base(on)
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'x', scope: 'shared' }] }) as any)
  await $.session.start({ cwd: '/wt/c', surface: 'terminal', isInteractive: true })
  const ids = async (t: string[]) => (await ($.prompt.compose as any)(compose(t))).sections.map((s: any) => s.id)
  expect(await ids([])).toContain('loom:contract-first')
  expect(await ids(['teammate'])).not.toContain('loom:contract-first')
  expect(await ids(['analysis'])).not.toContain('loom:contract-first')
  const s = (await ($.prompt.compose as any)(compose([]))).sections.find((x: any) => x.id === 'loom:contract-first')
  expect(s.scope).toBe('session')
  expect(s.text.split('\n').length).toBeLessThanOrEqual(6)
})

const wrote = (s: ReturnType<typeof sim>, agentId: string | undefined, path: string, opts: { fail?: boolean } = {}) =>
  call(s, { tool: 'Write', agentId, file_path: path }, () => (opts.fail ? { isError: true } : {})).then(async r => {
    await s.g.contract({ tool: 'Write', agentId, file_path: path }, opts.fail ? { isError: true } : {})
    return r
  })
const decisions = (s: ReturnType<typeof sim>) => s.g.hive.digest()

test('contract write by main before any loom agent is posted as a decision', async () => {
  for (const p of [X + '/test/contract.ts', X + '/tests/contract-api.test.ts', X + '/src/api.contract.test.ts']) {
    const s = sim()
    await wrote(s, undefined, p)
    expect(s.events.filter(e => e.type === 'post' && e.kind === 'decision').length).toBe(1)
    expect(decisions(s)).toContain(p)
  }
})

test('contract post is skipped for other paths, failed writes, loom agents and live loom agents', async () => {
  const none = async (s: ReturnType<typeof sim>, who: string | undefined, p: string, o = {}) => {
    await wrote(s, who, p, o)
    expect(s.events.filter(e => e.type === 'post').length).toBe(0)
  }
  await none(sim(), undefined, X + '/src/a.ts')
  await none(sim(), undefined, X + '/test/contract.ts', { fail: true })
  await none(sim([agent('b1', 'builder')]), 'b1', X + '/test/contract.ts')
  await none(sim([agent('b1', 'builder')]), undefined, X + '/test/contract.ts')
})
