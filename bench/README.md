# loom bench

A/B benchmark: does the loom plugin make multi-agent work better than plain Claude Code subagents?

## Run

```
CLAUDE_CONFIG_DIR=<config dir> node bench/run.mjs --arm both --runs 5 --model haiku --concurrency 2
```

- `--arm loom|plain|both` (default both), `--runs N` per arm (default 1), `--model` (default haiku), `--concurrency` (default 2).
- `--fixture shop|contract|shared` (default shop): which `bench/fixtures/<name>/` to run. Each holds `repo/` (copied to the run dir, includes `TASK.md`), `hidden/` (acceptance tests) and `split.txt` (how the prompt splits the work across three subagents). `shop` is easy (plain subagents usually pass everything). `contract` leaves the event names, payload and bus API between `events.js`, `orders.js` and `report.js` to the agents, so it only passes if they agree on an interface. `shared` has all three agents edit one file, src/cart.js, and agree on the unspecified signatures of `applyDiscount` and `applyTax`.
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

## Reading it

Results go to `bench/results/<stamp>.json` and `.md`: mean and median per arm, then one row per run.
Loom is better only if pass rate is equal or higher and cost, wall time and model calls are not clearly worse.
With few runs the spread is large: compare medians, and use at least 5 runs per arm before concluding.
Cost and turns include the coordinating main agent; compare agent model calls to see where extra turns come from.
The shop fixture's traps (duplicate skus in one order, all-or-nothing orders) only pass if the agents agree on a contract.
