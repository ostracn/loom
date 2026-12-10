#!/usr/bin/env node
// A/B benchmark: loom plugin vs plain subagents. See bench/README.md.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const args = process.argv.slice(2)
const opt = (k, d) => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1] : d)
const armOpt = opt('arm', 'both')
const runs = Number(opt('runs', 1))
const model = opt('model', 'haiku')
const fixture = opt('fixture', 'shop')
const fx = path.join(here, 'fixtures', fixture)
if (!fs.existsSync(path.join(fx, 'repo'))) {
  console.error('unknown fixture: ' + fixture + ' (have: ' + fs.readdirSync(path.join(here, 'fixtures')).join(', ') + ')')
  process.exit(2)
}
const plugin = path.resolve(opt('plugin', repo))
const labelOpt = opt('label', null)
const conc = Number(opt('concurrency', 2))
const arms = armOpt === 'both' ? ['plain', 'loom'] : [armOpt]
if (!['loom', 'plain', 'both'].includes(armOpt) || !(runs > 0) || !(conc > 0)) {
  console.error('usage: node bench/run.mjs --arm loom|plain|both --runs N --model haiku --concurrency 2 --fixture shop|contract|shared|clobber')
  process.exit(2)
}
const cfg = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
const base = 'Read TASK.md. Do it with three subagents working in parallel: ' + fs.readFileSync(path.join(fx, 'split.txt'), 'utf8').trim() + ' Wait for all, run node --test, fix failures, then stop. Work in this directory on the current branch: do not create branches, worktrees or commits.'
const extra = {
  loom: ' Use loom roles: loom:feature-builder (two instances) and loom:unit-tester.',
  plain: ' Use general-purpose subagents.',
}
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=b@b', ...a], { cwd })

const readJsonl = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  } catch {
    return []
  }
}
// model calls = distinct assistant message ids; user turns = user records with plain text (not tool results)
function countFile(f) {
  const ids = new Set()
  let user = 0
  for (const r of readJsonl(f)) {
    if (r.type === 'assistant' && r.message?.id) ids.add(r.message.id)
    if (r.type === 'user' && r.message?.role === 'user') {
      const c = r.message.content
      const isResult = Array.isArray(c) && c.some((b) => b.type === 'tool_result')
      if (!isResult && !r.isMeta) user++
    }
  }
  return { calls: ids.size, user }
}

function transcripts(dir) {
  const proj = path.join(cfg, 'projects')
  const want = fs.realpathSync(dir).replace(/[^a-zA-Z0-9]/g, '-')
  let d = path.join(proj, want)
  if (!fs.existsSync(d)) {
    const hit = fs.existsSync(proj) && fs.readdirSync(proj).find((n) => n.endsWith(path.basename(dir)))
    if (!hit) return { main: null, subs: [] }
    d = path.join(proj, hit)
  }
  const mains = fs.readdirSync(d).filter((n) => n.endsWith('.jsonl'))
  const main = mains.length ? path.join(d, mains[0]) : null
  const subs = []
  for (const m of mains) {
    const sd = path.join(d, m.replace(/\.jsonl$/, ''), 'subagents')
    if (fs.existsSync(sd)) for (const n of fs.readdirSync(sd)) if (n.endsWith('.jsonl')) subs.push(path.join(sd, n))
  }
  return { main, subs }
}

// newest log file; type:'session' is the final summary, type:'turn' has {agentId, ms}
function loomLog(dir) {
  const ld = path.join(dir, '.loom', 'logs')
  if (!fs.existsSync(ld)) return null
  const names = fs.readdirSync(ld).filter((x) => x.endsWith('.jsonl')).map((n) => path.join(ld, n))
  if (!names.length) return null
  const newest = names.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
  const recs = readJsonl(newest)
  const s = recs.filter((r) => r.type === 'session').pop() ?? {}
  const turns = recs.filter((r) => r.type === 'turn')
  const ms = turns.map((t) => t.ms).filter((x) => typeof x === 'number')
  return {
    turns: s.turns ?? turns.length,
    mainTurns: turns.filter((t) => t.agentId === 'main').length,
    posts: s.posts ?? null,
    wakes: s.wakes ?? null,
    sent: s.sent ?? null,
    turnS: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length / 1000 : null,
    session: s,
  }
}

function runClaude(prompt, dir, arm) {
  const a = ['-p', '--model', model, '--permission-mode', 'auto', '--output-format', 'json']
  // -p loads claude.ai connector tools (~5k tokens/call) only when a plugin registers a tool; strict keeps both arms equal
  a.push('--strict-mcp-config')
  if (arm === 'loom') a.push('--plugin-dir', plugin)
  return new Promise((resolve) => {
    const t0 = Date.now()
    const p = spawn('claude', a, { cwd: dir, env: process.env, shell: process.platform === 'win32', stdio: ['pipe', 'pipe', 'pipe'] })
    p.stdin.end(prompt)
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => resolve({ ms: Date.now() - t0, out, err, code }))
  })
}

async function one(arm, i, stamp) {
  const dir = path.join(os.tmpdir(), 'loom-bench', stamp + '-' + arm + '-' + i)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.cpSync(path.join(fx, 'repo'), dir, { recursive: true })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'fixture')
  const res = await runClaude(base + extra[arm], dir, arm)
  let j = {}
  try {
    j = JSON.parse(res.out)
  } catch {}
  const tr = transcripts(dir)
  const agents = tr.subs.map((f) => countFile(f))
  const main = tr.main ? countFile(tr.main) : { calls: 0, user: 0 }
  fs.cpSync(path.join(fx, 'hidden'), path.join(dir, 'hidden'), { recursive: true })
  const g = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...fs.readdirSync(path.join(fx, 'hidden')).map((n) => 'hidden/' + n)], { cwd: dir, encoding: 'utf8' })
  const txt = (g.stdout || '') + (g.stderr || '')
  const num = (k) => Number((txt.match(new RegExp('^# ' + k + ' (\\d+)', 'm')) || [])[1] ?? 0)
  const total = fs.readdirSync(path.join(fx, 'hidden')).reduce((s, n) => s + (fs.readFileSync(path.join(fx, 'hidden', n), 'utf8').match(/^test\(/gm) || []).length, 0)
  const pass = num('pass')
  const sum = (k) => agents.reduce((s, x) => s + x[k], 0)
  const row = {
    arm, label: labelOpt && (arm === 'loom' || arms.length === 1) ? labelOpt : arm, run: i, dir, exit: res.code,
    pass, total, passRate: total ? pass / total : 0,
    wallS: res.ms / 1000,
    costUsd: j.total_cost_usd ?? null,
    mainTurns: j.num_turns ?? null,
    mainCalls: main.calls,
    agents: agents.length,
    agentCalls: sum('calls'),
    agentUserTurns: sum('user'),
    modelCalls: main.calls + sum('calls'),
    loom: arm === 'loom' ? loomLog(dir) : undefined,
    error: j.is_error ? String(j.result ?? '').slice(0, 300) : res.code ? res.err.slice(0, 300) : undefined,
  }
  console.error(arm + '#' + i, JSON.stringify({ pass, total, wallS: row.wallS, costUsd: row.costUsd }))
  return row
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const jobs = arms.flatMap((arm) => Array.from({ length: runs }, (_, i) => [arm, i + 1]))
const rows = []
await Promise.all(
  Array.from({ length: Math.min(conc, jobs.length) }, async () => {
    while (jobs.length) {
      const [arm, i] = jobs.shift()
      rows.push(await one(arm, i, stamp))
    }
  }),
)
rows.sort((a, b) => a.arm.localeCompare(b.arm) || a.run - b.run)

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN)
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN
}
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a')
const metrics = [['passRate', 'pass rate', 2], ['wallS', 'wall s', 1], ['costUsd', 'cost $', 4], ['mainTurns', 'main turns', 1], ['agentCalls', 'agent model calls', 1], ['modelCalls', 'all model calls', 1]]
const labels = [...new Set(rows.map((r) => r.label))]
const summary = {}
for (const arm of labels) {
  const rs = rows.filter((r) => r.label === arm)
  summary[arm] = Object.fromEntries(metrics.map(([k]) => { const v = rs.map((r) => r[k]).filter((x) => typeof x === 'number'); return [k, { mean: mean(v), median: median(v) }] }))
}
let md = '# loom bench ' + stamp + '\n\nfixture: ' + fixture + ', model: ' + model + ', runs per arm: ' + runs + '\n\n| arm | metric | mean | median |\n|---|---|---|---|\n'
for (const arm of labels) for (const [k, label, d] of metrics) md += '| ' + arm + ' | ' + label + ' | ' + f(summary[arm][k].mean, d) + ' | ' + f(summary[arm][k].median, d) + ' |\n'
md += '\n## Runs\n\n| label | run | pass | wall s | cost $ | main turns | agent calls | all calls | loom turns | loom main | posts | wakes/sent | turn s mean | error |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n'
for (const r of rows) md += '| ' + [r.label, r.run, r.pass + '/' + r.total, f(r.wallS, 1), f(r.costUsd, 4), r.mainTurns ?? 'n/a', r.agentCalls, r.modelCalls, ...(r.loom ? [r.loom.turns, r.loom.mainTurns, r.loom.posts ?? '-', r.loom.wakes ?? ('sent ' + (r.loom.sent ?? '-')), f(r.loom.turnS, 1)] : Array(5).fill('-')), (r.error ?? '').replace(/\|/g, '/')].join(' | ') + ' |\n'
const outDir = path.join(here, 'results')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, stamp + '.json'), JSON.stringify({ stamp, fixture, model, runs, summary, rows }, null, 2))
fs.writeFileSync(path.join(outDir, stamp + '.md'), md)
console.log(md)
