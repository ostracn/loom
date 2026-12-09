import { expect, test } from 'claude-code/testing'
import { isLoomRole, RULES, RULES_MARK, withRules } from '../hooks/rules'

test('a loom role gets the rules once, appended to its task', () => {
  const out = withRules('Fix the login bug.', 'loom:bugfixer')
  expect(out.startsWith('Fix the login bug.')).toBe(true)
  expect(out).toContain(RULES)
  expect(withRules(out, 'loom:bugfixer')).toBe(out)
  expect(out.split(RULES_MARK).length).toBe(2)
})

test('other agents are left alone', () => {
  for (const t of ['general-purpose', 'Explore', 'lab:runner', 'fork', undefined, 'loomy']) expect(withRules('task', t as string)).toBe('task')
  expect(isLoomRole('loom:tester')).toBe(true)
})

test('the block is short and covers the rules', () => {
  expect(RULES.split('\n').length).toBeLessThanOrEqual(15)
  for (const w of ['claims', 'loom_release', 'loom_send', 'read the file again', 'loom notice', 'loom_post', 'loom_hive', 'loom_fork', 'loom_inbox']) expect(RULES.toLowerCase()).toContain(w.toLowerCase())
})

import { planFrom } from '../hooks/rules'

test('planFrom: description plus the task head before the rules, files parsed, capped, urls and versions ignored', () => {
  const long = 'x '.repeat(300)
  const p = planFrom('fix math', withRules('Edit  src/math.js and ./tests/math.test.js,\nsee https://a.com/b/c v1.2 e.g. done. ' + long, 'loom:builder', 'DIGEST'))
  expect(p.text.startsWith('fix math: Edit src/math.js and ./tests/math.test.js, see')).toBe(true)
  expect(p.text).not.toContain('Loom rules')
  expect(p.text.length).toBeLessThan(270)
  expect(p.files).toEqual(['src/math.js', 'tests/math.test.js'])
  expect(planFrom(undefined, Array.from({ length: 15 }, (_, i) => 'a/f' + i + '.ts').join(' ')).files.length).toBe(10)
  expect(planFrom('', '').text).toBe('task')
})

test('rules: no reply-before-editing, no acknowledgement; wake rule stated', () => {
  expect(RULES).not.toContain('reply to that plan')
  expect(RULES).toContain('already posted to the hive as your plan')
  expect(RULES).toContain('never to agree or acknowledge')
  expect(RULES).toContain('loom_send or kind=question')
})

test('spawn hook: rules reach a loom role prompt, not a general one', async ($, on) => {
  const seen: string[] = []
  on('ui.log', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined as any }))
  on('session.id', () => ({ value: 'S1' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.register', (_, e) => ({ value: { tool: 'mcp__loom__' + e.name } }))
  on('agent.list', () => ({ value: <any>[] }))
  on('agent.spawn', (_, e) => {
    seen.push(e.prompt)
    return { model: 'haiku', agentId: 'n' + seen.length }
  })
  await $.session.start({ cwd: '/wt/s', surface: 'terminal', isInteractive: true })
  await $.agent.spawn({ prompt: 'do it', subagentType: 'loom:builder' } as any)
  await $.agent.spawn({ prompt: 'do it', subagentType: 'general-purpose' } as any)
  expect(seen.length).toBe(2)
  expect(seen[0]).toContain(RULES_MARK)
  expect(seen[1]).toBe('do it')
})
