# Task 8.1 end-to-end report

Setup: scratch repo outside the worktree (3 JS files, 1 test, a second git worktree `loom-e2e-wt/other`). Command:

```
CLAUDE_CONFIG_DIR=C:/Users/vsehd/.claude-sandbox claude -p --model haiku --plugin-dir <worktree> \
  --permission-mode acceptEdits --output-format stream-json --verbose \
  --allowedTools "Agent Read Edit Write Glob Grep Bash(node:*) Bash(git status:*) mcp__loom__loom_release mcp__loom__loom_announce mcp__loom__loom_send mcp__loom__loom_inbox" "<prompt>"
```

The prompt had the main thread spawn four background roles in one message: feature-builder, bugfixer and unit-tester on one worktree, all editing `src/math.js`, and a second feature-builder on another worktree. Two runs.

## Run 1 (second builder told to work in the other worktree by absolute path)

Exit 0, 66 log records: tool 32, claim 14, message 3, turn 9, deny 2, agent 4, error 1, session 1.

- Claims granted: 7 (feature-builder#1 on math.js and extra.js, bugfixer#1, unit-tester#1, feature-builder#2), all released.
- Claim denial naming the holder: unit-tester#1 on math.js, text "is claimed by bugfixer#1 (last write 0s ago)". It waited and edited after the release.
- Stale denial: bugfixer#1, "you saw v2, it is now v3 (last change by feature-builder#1)" with the diff of the added `div` function. Delivered as the tool error; the agent re-read.
- Announcement: feature-builder#1 announce, delivered 4, failed 0, seen by peers in their inbox. Two direct messages delivered.
- Metrics: session record turns 4, steps 29, output 9494 tokens, cacheRead 353963, costUsd 0.0141, costIsEstimate true, rate limits present.
- Error records: 1 (tool-error: a main-thread Bash outside the allowed list was refused).
- `.loom/` is in `.git/info/exclude`.
- Writes and Edits landed on disk: `git status` showed math.js and math.test.js modified, extra.js and sub.test.js created, other.js modified in the other worktree.

Bugs found in run 1:
1. Claim records for feature-builder#2 carried the main worktree while the path was in the other one: claims and versions were keyed by the agent's cwd worktree, not the file's. Two agents in different worktrees editing one shared path would not conflict, and notices would go to the wrong group. Fixed in `hooks/gate.ts` (`target` now lifts the file path to its own worktree root when it is outside the agent's); regression test in `tests/fixes.test.ts`.
2. Agent records showed turns 0, output 0 for agents because `agent.report` arrived about 4 ms before the agent's last `turn.complete`. Fixed in `hooks/telemetry.ts`: after a report, a later turn rewrites the record (latest wins); test added.

## Run 2 (after the fixes; second builder spawned with worktree isolation so its cwd is its own worktree)

Exit 0, 59 records: tool 23, claim 12, message 3, deny 1, turn 12, agent 12, session 1, error 0.

- Claim denial naming the holder: bugfixer#1 on math.js, "is claimed by feature-builder#1 (last write 1s ago)"; it retried after the release.
- Claims for feature-builder#2 are keyed to its own worktree (`.claude/worktrees/agent-...`); no claim, deny or notice crossed between the two worktrees. Its inbox held no edit notices.
- Announcement: delivered 3, failed 0. Two direct messages delivered.
- Agent records now carry turns and output (for example turns 2, out 1880 on the rewritten record); session: turns 6, output 8123, costUsd 0.0127, deniedClaim 1, errors 0.
- No stale denial occurred in this run (timing-dependent); it was seen in run 1.

## Not verified or open

- Why the spike saw allowed Writes and Edits not land: in both runs under `--permission-mode acceptEdits` every allowed Write and Edit landed. The earlier failure was probably a permission mode that denied edits in `-p` (no prompt to answer), but this was not reproduced.
- A subagent cannot be given an arbitrary cwd by the Agent tool; only worktree isolation gives a second worktree. An agent editing another worktree by absolute path now claims in that file's worktree but receives notices by its own.
- A delivered notice as injected context (as opposed to a tool error or inbox text) was not observed in the stream output.
- The agent record's `received` count is a snapshot and can lag the session total.

## Addendum: notice delivery

Change notices were delivered as tool-result context and acted on. In run 1 a role replied: "A loom notice says feature-builder#1 changed src/math.js since my read, so I will re-read it before editing." The main thread also relayed notice content (claims and versions) in its summary.


## Acceptance run (interactive session, Code Mode off)

A regular `claude --model haiku --plugin-dir <loom>` session in a scratch repo with a second worktree, driven from a terminal multiplexer. One prompt spawned three agents (two feature-builders, one code-reviewer) and had main edit alongside them.

| Criterion | Evidence |
| --- | --- |
| Claim per file, per agent; denial names the holder | Main's Edit on src/util.js: "is claimed by feature-builder#2 (last write 26s ago). Do not edit it; message the holder with loom_send…" |
| Explicit release | feature-builder#1 called loom_release on src/math.js: "Released …src/math.js" |
| Release by idle timeout | Main was told feature-builder#2 released src/util.js after going idle |
| Versions, diff, stale-read block | Main's Edit after an outside append: "changed since you read it: you saw v2, it is now v3 (last change by outside). Changes v2 to v3: @@ line 8 @@ +// outside" |
| Notices of peers' changes | feature-builder#1 reported loom notices for the outside change to math.js and feature-builder#2's change to util.js |
| Separate worktrees | Main's Edit of loom-acc-wt/other/src/util.js went through while util.js was claimed in the first worktree |
| Swarm discussion | code-reviewer#1's announcement went to main and both feature-builders; its direct message went to main; both feature-builders woke on the announcement |
| Rules block at spawn | feature-builder#1 quoted the `<!-- loom-rules -->` block "from its task prompt"; main confirmed it never wrote it |
| Role-specific tools | code-reviewer#1 listed Read, Grep, Glob, SendMessage and the loom message tools, with no Edit or Write, and could not edit |
| Spawns in the pane, not the chat | Each spawn row read "loom: feature-builder#1 running (see /loom)"; the pane opened by itself on the first spawn |
| Mailbox: announcements and direct messages only | Mailbox showed "announce code-reviewer#1: …" and "direct code-reviewer#1 -> main: …"; no claim traffic. The run found the host's teammate idle reports there too, fixed in 1229187 and rechecked live |
| Metrics, no prompts | Metrics tab: subagents 3, peak 3, wall, turns 13, steps 31, tool calls 22, tokens and cache, costs marked as estimates, claims 3, denied 2, messages 4, plus a row per instance with main included |
| Error log | Errors tab: "No errors." (the unseen badge was checked in run 2) |
| Keyboard | ctrl+x then Tab gives the pane the keys, and hotkeys 1–4 switch tabs |
| Session record | .loom/logs/<session>.0.jsonl: 46 records (tool, claim, turn, announce, direct, stale, session); the session line has reason, agents 3, spawnsByRole, turns 13, deniedClaim 1, deniedStale 1, mainCostUsd and rateLimits, and no prompt text |

Tests: plugin tests 92 pass, npm test 14 pass, tsc clean.

Still open: three background spawns in one message still draw the host's "3 background agents launched" row with one line per agent beneath it. The author field in the manifest and the marketplace OWNER placeholder are unset. Most of the 64 roles were not exercised live.
