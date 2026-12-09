# loom

A Claude Code mod for a roster of 64 specialized subagents that work together.

- **Enforced edit claims:** an agent claims each file it writes, per worktree. Other agents cannot edit a claimed file until the claim is released, and the denial names the holder.
- **Tracked file state:** every finished write bumps the file's version and is broadcast with its diff to agents on the same worktree. An edit based on a stale read is blocked until the agent re-reads.
- **Shared hive:** every loom agent reads a digest of the repository's hive in its prompt, posts its plan before its first tool (other tools are refused until then), and exchanges plans, ideas, findings, questions, replies and decisions with every live peer across worktrees (`loom_post`, `loom_hive`). The hive is kept in `<main worktree>/.loom/hive/<session>.jsonl`, one file per session so concurrent sessions never overwrite each other, read as the union (newest 500 entries; post ids look like `k7f2-12`). `loom_fork` hands side work to a child agent; `loom_send` and `loom_inbox` message one agent; `loom_release` frees a claim early.
- **Metrics:** spawn-to-first-tool, turn and tool p50/p95, post-to-reply latency, cost per agent, changed file and post, and cache hit rate are in the pane's data and the session record.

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

## Known limits

- Subagent rows in the main chat are a one-line stub; results are still delivered.
- Costs are estimates, derived from token counts and the engine's reported figures.
- A claim is keyed by the worktree that holds the file. A subagent shares its parent's working directory unless it is spawned with worktree isolation, so notices follow the agent's own worktree.
- An agent record in the log is a snapshot written at its report and rewritten if a later turn lands; the latest record per agent wins.

## License

MIT. See [LICENSE](LICENSE).
