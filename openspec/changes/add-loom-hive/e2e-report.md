# add-loom-hive e2e report

## Smoke run (all 64 roles, headless)

8 headless sessions of 8 roles, 4 at a time, Haiku.

| Measure | Result |
|---|---|
| Roles OK / errors | 64 / 0 |
| Wall time | 102 s |
| Cost | ~$0.237 total, ~$0.002 per agent |
| Spawn to first tool | p50 ~8.4 s, max 9.9 s (4 sessions in parallel) |
| Post to first reply | p50 3.8-8.6 s per session |
| Cache hit | ~55% |
| loom_post before first Read | every role |
| Plan refusals | 2 (script-writer, tutorial-writer), recorded and recovered |

## Interactive run

Claude Code 2.1.340, tmux 220x60, auto mode, Haiku. feature-builder, code-reviewer, unit-tester on sub/mul/div.

| Measure | Result |
|---|---|
| Spawn to first tool | p50 2.7 s, p95 2.8 s |
| Turn | p50 2.9 s, p95 23.1 s |
| Tool | p50 102 ms, p95 2.5 s |
| Post to first reply | p50 2.2 s |
| Cost | agents ~$0.0247 (~$0.0082 per agent), main ~$0.0585 |
| Cost per changed file / post | ~$0.0124 / ~$0.0025 |
| Cache hit | 89% |
| Posts / DMs | 10 (3 plans, findings, 4 replies) / 6 |
| Tests | 23 passing |

The 2 entries in the Errors tab were ordinary tool errors (a failed Bash in main, a Read of a missing path), not loom faults.

## Fork run

| Step | Result |
|---|---|
| Caller | unit-tester#1 called loom_fork with role code-searcher |
| Child | code-searcher#1 ran nested under it in the pane tree; first tool 2.5 s; ~$0.0064 |
| Hive | child posted the add() caller list; the parent and the reviewer replied |

An earlier run found the host refuses parentAgentId spawns from teammates ("teammates cannot fork"). loom now retries once at top level only for that refusal, keeps the caller as parent in its own tree, and leaves the depth cap in force.

## Host limits

Cannot be changed by a mod (verified with a render probe).

| Host behaviour | Note |
|---|---|
| "N background agents launched" row, one line per agent | Drawn by the host without any ui.render event |
| "Teammate @x finished" preview row for named teammates | Drawn by the host even though loom hides the protocol message |

Both stay. loom adds one dim line per agent and keeps details in the pane (/loom).
