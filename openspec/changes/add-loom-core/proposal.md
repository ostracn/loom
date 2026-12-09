# Proposal

## Why

Claude Code subagents today only report back to their parent. They cannot see each other, so several agents working in one worktree overwrite each other's edits or act on file contents that have since changed. Their spawns and progress also crowd the main chat, and nothing records what a swarm cost or where it failed. Loom is a Claude Code mod that lets a roster of specialised haiku subagents work together safely and visibly.

## What Changes

- Enforced per-file edit claims. An agent claims each file it writes. Other agents' edits to that file are denied until the claim is released explicitly or after an idle timeout, or the holder ends.
- Tracked file versions within each worktree. Every finished write bumps the file's version, and its diff goes to the agents on that worktree. An edit made from a stale read is denied until the agent re-reads.
- Two message scopes. Worktree notices (claims, releases, diffs) reach only agents on the same worktree. Announcements and direct messages reach any agent in the swarm.
- A roster of 64 distinct agent roles, each spawnable any number of times. One shared rules block is added to every role at spawn. Skills tell the main thread which role to spawn for what.
- A loom pane docked beside the chat, with tabs for agents, the mailbox (announcements only, no claim traffic), metrics and errors. Subagent spawns and chatter move out of the main chat into the pane.
- Per-session metrics: cost, tokens by kind, agent time, turns, time per turn, tool calls, denials and more, per agent and per session, kept in a log on disk.
- Structured error logging of failed turns, failed agents, tool errors, API errors, rate limits and loom's own faults.

## Capabilities

### New Capabilities

- `edit-claims`: who may write which file, and when a claim starts and ends.
- `file-versions`: per-worktree file versions, stale-read blocking and change broadcasts.
- `agent-messaging`: announcements, direct and role-addressed messages, and their scopes.
- `agent-roster`: the 64 roles, the shared rules block, and spawn guidance for the main thread.
- `swarm-pane`: the docked pane, its tabs, and keeping subagent activity out of the main chat.
- `session-metrics`: per-agent and per-session usage and timing metrics, live and on disk.
- `error-log`: recording and showing failures across the swarm.

### Modified Capabilities

None; this is the first change in the repository.

## Impact

- New mod source in the repo: plugin manifest, hooks module, agent role files and skills.
- Uses Claude Code's mod API (build 2.1.340 or later): `tool.call`/`tool.check`, `agent.spawn`, `agent.report`, `turn.complete`, `session.send`/`session.receive`, `ui.render`, `$.state`, `$.store`, `$.fs`.
- Writes logs under `.loom/` in each project, which loom adds to git's local exclude list.
- Depends on the answers from `spike-coordination-api`. The decisions marked "pending spike" in design.md change if the spike says otherwise.
- Running many agents at once is capped by `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`, 20 by default.
