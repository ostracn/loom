# loom

A Claude Code mod for a roster of 64 specialized subagents that work together.

- **Advisory edit claims:** an agent's first write to a file records it as the editor, per worktree. A second writer is not refused: both get a one-line notice, and the stale-read check still refuses a whole-file Write on a file that changed since it was read (an anchored Edit goes through with a notice).
- **Tracked file state:** every finished write bumps the file's version and is broadcast with its diff to agents on the same worktree. A Write based on a stale read is blocked until the agent re-reads; an Edit is let through, since its exact anchor protects a peer's change, and the writer gets a notice.
- **Shared hive:** agents read a digest of the repository's hive, post a plan before their first tool, and exchange plans, findings, questions and decisions with live peers across worktrees. `loom_fork` hands side work to a child, `loom_send` and `loom_inbox` message one agent, `loom_release` frees a claim early.
- **Metrics:** speed, cost, wakes and turns per agent, in the pane and the session record.

## Install

For development, load the folder directly:

```
claude --plugin-dir /path/to/loom
```

From a marketplace (this repo carries `.claude-plugin/marketplace.json`):

```
/plugin marketplace add ostracn/loom
/plugin install loom@loom
```

## Use

- **Pane:** `/loom` opens the loom pane. It also opens on the first loom spawn. Tabs: Swarm (agent tree plus live conversation), Hive (threaded feed), Metrics (Speed, Cost, Work), Errors (with an unseen-error badge).
- **Roles:** spawn any `loom:<role>` subagent, for example `loom:feature-builder`, `loom:bugfixer`, `loom:unit-tester`. The `loom-roster` skill says which role fits which work and how to split work across instances without collisions.
- **Logs:** each session writes JSONL records (turn, agent, tool, claim, deny, message, error, session) to `.loom/logs/` in the worktree. Records hold ids, counts and durations only, never prompts, output or file text. `.loom/` is added to `.git/info/exclude` at session start.

## Hive

Posts are stored in `<main worktree>/.loom/hive/<session>.jsonl`, one file per session so concurrent sessions never overwrite each other, read as the union (newest 500 entries; ids look like `k7f2-12`). Replies thread under the post they answer.

Only a direct message (`loom_send`) or a post of kind `question` wakes its recipient. Every other post reaches peers as a notice on their next tool result, so agents do not spend turns acknowledging each other.

## Contract first

Loom adds a short note to the main session's prompt: before spawning loom agents whose work connects, write the shared interface yourself as a small contract test, then spawn them all in one message and run them in the foreground when you need every result. A successful main-session write to `test/contract*` or `*.contract.test.*` before any loom agent is live is posted to the hive as a decision, so the digest carries the path.

## loom_fork

Yes, a subagent can spawn a subagent: a role child or a fork of itself. Depth is bounded by the host's nesting cap `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`. The host refuses forks from teammates ("teammates cannot fork"); loom then retries once at top level, keeps the caller as parent in its own tree, and the depth cap stays in force.

## Pane

Tabs: 1 Swarm, 2 Hive, 3 Metrics, 4 Errors. `ctrl+x` then `Tab` focuses it.

## Metrics

Speed (spawn to first tool, turn and tool p50/p95, post to first reply), cost (per agent, changed file and post, cache hit rate) and work (turns, wakes, turns per agent). Measured numbers are in `openspec/changes/archive/2026-12-09-add-loom-hive/e2e-report.md`.

## Known limits

- Subagent rows in the main chat are a one-line stub; results are still delivered.
- Host-drawn rows loom cannot hide: the "N background agents launched" row with one line per agent, and the "Teammate @x finished" preview row for named teammates. loom adds one dim line per agent; details are in the pane (`/loom`).
- Costs are estimates, derived from token counts and the engine's reported figures.
- A claim is keyed by the worktree that holds the file. A subagent shares its parent's working directory unless it is spawned with worktree isolation, so notices follow the agent's own worktree. Edit notices also reach agents editing the same path in another worktree of the repository.
- An agent record in the log is a snapshot written at its report and rewritten if a later turn lands; the latest record per agent wins.

## License

MIT. See [LICENSE](LICENSE).
