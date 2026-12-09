# Design

## Context

Live probe (2.1.340): the model names its loom spawns, so each runs as an `in_process_teammate` that idles and wakes on messages; its reports reach main as `UserMessage` rows whose text is `idle_notification` JSON. Parallel spawns draw one host row ("N background agents launched", one line per agent): only the first Agent call's `ToolUse` is raised with its input, the rest only with `{}`. The engine nests agents: `$.agent.spawn({ parentAgentId })` makes a child of that agent, `subagentType: "fork"` copies it, bounded by `$.agent.limits().depth` (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`).

## Goals / Non-Goals

**Goals:** agents visibly exchange plans and replies; knowledge persists for the repo; metrics show what a result cost and how long it took.

**Non-Goals:** semantic search over the hive (substring and file filters only); a benchmark harness comparing swarm vs single agent; changing the host's teammate model.

## Decisions

1. **Hive store**: one file per session, `<main worktree root>/.loom/hive/<sessionId>.jsonl`, one entry per line `{id, at, from, role, kind, text, re?, files?}`, kinds `plan | idea | finding | question | reply | decision`. A session rewrites only its own file whole on each post (`$.fs` has no append) and never writes another's, so concurrent sessions cannot overwrite each other (a single shared file lost 78 of 130 posts across 4 live sessions). Reading (digest at spawn, `loom_hive`, reply lookup, a 5 s refresh for the pane) is the union of every file in `.loom/hive/` plus the old single `.loom/hive.jsonl` when present (read-only, never deleted), newest 500 of the union and newest 500 per own file. Post ids are `<first 4 chars of the session id>-<n>` (e.g. `k7f2-12`): unique across sessions, short to type; `loom_post`'s `re` takes one, with or without a leading `#`. Shared across worktrees because knowledge is about the repo, not one checkout. Alternative `$.store`: per user, not per repo, and invisible to git-ignored tooling.
2. **Hive first, without a tool round-trip**: the spawn prompt gets the rules block plus a digest (decisions first, then the newest entries, at most ~1500 characters). The agent has read the hive before its first tool, at zero extra turns. `loom_hive({ query?, file?, limit? })` reads more on demand.
3. **Plan before tools**: a loom agent's first tool call that is not a loom tool is refused with "post your plan first: loom_post kind=plan" until it has posted one. This makes every agent present its idea to its peers. Diagnosis-only roles pay one extra call; accepted.
4. **`loom_post({ kind, text, re?, files? })`** replaces `loom_announce`: stores the entry and sends it to every other live loom agent (all worktrees) as `[loom hive #k7f2-12 plan from feature-builder#1] …  reply: loom_post kind=reply re=k7f2-12`. A reply also goes straight to the author of the post it answers. Main gets posts of kind `decision` and `question` and replies to its own posts; the Mailbox shows all. `loom_send` stays for direct messages.
5. **Rules text** adds: follow hive decisions; reply to a plan touching your files (agree, object or suggest) before you edit them; post findings and decisions as you learn them; fork research or side work that would take more than a few tool calls.
6. **`loom_fork({ task, role? })`**: `$.agent.spawn({ prompt, subagentType: role ? 'loom:'+role : 'fork', parentAgentId: caller })`; the result names the child or carries the engine's deny reason, depth cap included. The registry keeps `parentId` for the tree. The child gets the rules and digest like any loom spawn.
7. **Metrics** (no prompt text, as before): per agent spawn-to-first-tool ms; turn and tool durations with p50/p95; for each post, time to its first reply; cost per agent, per changed file (versions bumped by that agent), per post; cache hit rate = cacheRead / (input + cacheRead + cacheWrite). All in the session record.
8. **Pane**: tabs `1 Swarm  2 Hive  3 Metrics  4 Errors`. A header line with live/idle/done counts, est. cost, p50 turn, posts and an error badge. Swarm shows the agent tree (status glyph, instance coloured by a stable per-instance colour, current activity such as "editing src/math.js", claims held, cost, turns), then the last conversation lines (`10:53 feature-builder#1 PLAN add sub() …`, replies indented under their post). Hive shows the whole feed, threaded. Metrics is grouped into Speed, Cost and Work. Single column; it fits the 90-column pane.
9. **Chat**: `UserMessage` rows from a loom teammate whose text is host protocol JSON draw nothing. The grouped spawn row: the first loom `ToolUse` draws one line counting the loom calls made in that assistant message, and loom `ToolUse` rows with `{}` input draw nothing. If the host still draws its own header, it is recorded as a host limit.

## Risks / Trade-offs

- Talking costs tokens: each post is delivered to every live peer. Shortcut: deliver plans and ideas only to agents sharing a file or role, with `files`, once swarms grow past ~8.
- The plan-before-tools refusal adds a turn per agent. Measured in the metrics.
- The hive file grows across sessions; capped at 500 entries.
