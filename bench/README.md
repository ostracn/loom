# loom bench

A/B benchmark: does the loom plugin make multi-agent work better than plain Claude Code subagents?

## Run

```
CLAUDE_CONFIG_DIR=<config dir> node bench/run.mjs --arm both --runs 5 --model haiku --concurrency 2
```

- `--arm loom|plain|both` (default both), `--runs N` per arm (default 1), `--model` (default haiku), `--concurrency` (default 2).
- `--fixture shop|contract|shared|clobber` (default shop): which `bench/fixtures/<name>/` to run. Each holds `repo/` (copied to the run dir, includes `TASK.md`), `hidden/` (acceptance tests) and `split.txt` (how the prompt splits the work across three subagents). `shop` is easy (plain subagents usually pass everything). `contract` leaves the event names, payload and bus API between `events.js`, `orders.js` and `report.js` to the agents, so it only passes if they agree on an interface. `shared` has all three agents edit one file, src/cart.js, and agree on the unspecified signatures of `applyDiscount` and `applyTax`. `clobber` has three agents each add a plugin and regenerate the whole of src/index.js, so a plain agent writing from a stale read can drop the others' plugins (8 acceptance tests).
- `--plugin <dir>` (default: repo root) picks the plugin checkout for the loom arm; `--label <name>` (default: the arm) names it in results, e.g. `--arm loom --plugin C:/old/loom --label loom-old`. Results group by label.
- Each run copies the fixture's `repo/` to `<tmpdir>/loom-bench/<stamp>-<arm>-<i>`, commits it, and runs
  `claude -p --model <m> --permission-mode auto --output-format json` there. The loom arm adds `--plugin-dir <repo root>`.
  The environment is passed through, so set `CLAUDE_CONFIG_DIR` to a sandbox profile. Real runs cost money. Both arms pass `--strict-mcp-config`: in `claude -p`, a plugin that registers any tool makes the session also load the account's claude.ai connector tools (~5k tokens per call) that a plain `-p` session does not load, so without the flag the loom arm pays for tools neither arm uses (interactive sessions load them either way).
- Both arms get the same task (`TASK.md` of the fixture, three parallel subagents); only the named roles differ.

## What is measured

| metric | source |
|---|---|
| pass rate | `bench/fixtures/<name>/hidden/*.test.mjs` (14 tests each), copied into the run dir only after the agents stop |
| wall s | process start to exit |
| cost $ | `total_cost_usd` of the json result |
| main turns | `num_turns` of the json result |
| agent model calls | distinct assistant message ids in each subagent transcript under `<config>/projects/<cwd>/<session>/subagents/` |
| all model calls | main session calls plus agent model calls |
| loom turns, loom main, posts, wakes/sent, turn s mean | newest `<run dir>/.loom/logs/*.jsonl`: final `session` record (turns, posts, wakes or sent) and `turn` records (main = agentId main; mean of ms) |

Per-run user-turn counts are also in the json (`agentUserTurns`).

## Results (2026-12-09, Haiku, 6 runs per arm, medians, --strict-mcp-config)

| fixture | pass plain / loom | cost $ plain -> loom | wall s plain -> loom | main turns | agent model calls |
|---|---|---|---|---|---|
| shop | 1.00 / 1.00 | 0.0201 -> 0.0219 (+9%) | 59.6 -> 60.4 (+1%) | 7 -> 2 | 12.5 -> 14 |
| contract | 1.00 / 1.00 | 0.0199 -> 0.0234 (+18%) | 56.6 -> 65.6 (+16%) | 3 -> 2 | 14 -> 15 |
| shared | 1.00 / 1.00 | 0.0200 -> 0.0222 (+11%) | 49.0 -> 55.7 (+14%) | 2 -> 2 | 15.5 -> 17 |

Plain subagents pass all 14 acceptance tests on every fixture, so loom has no correctness to win here. The agents now cost about the same in both arms (contract: cache writes 35.1k vs 34.4k tokens per run). The remaining gap is main's fixed context: the listing of 64 roles goes with every main call (contract: +8.8k cache-write and +44k cache-read tokens per run).

## Reading it

Results go to `bench/results/<stamp>.json` and `.md`: mean and median per arm, then one row per run.
Loom is better only if pass rate is equal or higher and cost, wall time and model calls are not clearly worse.
With few runs the spread is large: compare medians, and use at least 5 runs per arm before concluding.
Cost and turns include the coordinating main agent; compare agent model calls to see where extra turns come from.
The shop fixture's traps (duplicate skus in one order, all-or-nothing orders) only pass if the agents agree on a contract.

## Results (2026-12-10, Haiku, 6 runs per arm, medians, after shortening role descriptions to 60 chars)

| fixture | pass plain / loom | cost $ plain -> loom | wall s plain -> loom |
|---|---|---|---|
| contract | 1.00 / 1.00 | 0.0185 -> 0.0208 (+12%) | 53.5 -> 60.2 (+13%) |
| shared | 1.00 / 1.00 | 0.0175 -> 0.0204 (+17%) | 46.9 -> 76.5 (+63%) |
| clobber | 1.00 / 1.00 | 0.0195 -> ~0.0226 (+16%) | 47.5 -> ~56.6 (+19%) |

Same-day control on shared with the previous build (long descriptions): cost 0.0221, wall 72.9. Shorter descriptions cut loom's cost by about 8% there; the slower wall time today is not from this change. In clobber, plain subagents did not lose each other's work (8/8 in all 6 runs), so it shows no correctness gain yet.
