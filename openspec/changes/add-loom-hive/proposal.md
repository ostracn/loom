# Proposal

## Why

Loom agents coordinate on edits but rarely talk: nothing makes them share a plan, read what others learned, or answer each other. The owner wants to watch agents present ideas to one another, build on shared knowledge, fork side work to children, and wants latency and cost per outcome measured. The pane and the main chat still show host clutter (a grouped spawn row, teammate idle reports).

## What Changes

- A persistent **hive**: shared knowledge for the repository (all worktrees, across sessions). Agents post plans, ideas, findings, questions, replies and decisions; each post goes to live peers at once.
- Every loom agent starts with a hive digest in its prompt, so it reads the hive before any tool. Its first non-loom tool call is refused until it has posted its plan, so peers can object or build on it.
- Replies thread on a post (agree, object, suggest), making conversations visible.
- **Forking**: a loom agent can spawn a child (a roster role or a fork of itself) for research or side work, within the host's nesting depth.
- **Latency and cost metrics**: spawn-to-first-tool, turn and tool p50/p95, post-to-first-reply, cost per agent, per changed file and per post, cache hit rate.
- **Pane redesign**: one Swarm view with an agent tree, live activity and a live conversation feed; Hive, Metrics and Errors tabs.
- **Chat**: loom teammate idle reports and the grouped spawn row no longer clutter the main chat.
- **BREAKING**: `loom_announce` is replaced by `loom_post`.

## Capabilities

### New Capabilities
- `hive-knowledge`: the shared, persistent knowledge store, the hive-first start and the plan-before-tools rule.
- `agent-forking`: loom agents spawning child agents.

### Modified Capabilities
- `agent-messaging`: announcements become hive posts with threaded replies.
- `swarm-pane`: the redesigned pane and the quieter main chat.
- `session-metrics`: latency and cost-effectiveness figures.

## Impact

hooks/ (gate, register, messaging, rules, metrics, telemetry, pane, a new hive module), tests/, agents/ rules text, README.
