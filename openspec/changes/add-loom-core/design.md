# Design

## Context

Loom is a Claude Code mod: one hooks module, agent role files and skills, loaded by Claude Code 2.1.340 or later. The specs in this change define the behaviour; this file covers how. The API questions this design depended on were settled by `spike-coordination-api` (see Decisions).

API facts this design relies on, from the mod API declarations (`claude-code.d.ts`, 2.1.340):
- every `tool.call` input carries the calling subagent's `agentId`, absent for the main conversation (:392-401)
- `$.agent.list()` gives each agent's `type`, `cwd`, `status`, `startTime` and usage (:193-345)
- `$.state.set` takes `ifVersion` for compare-and-set (:4936-4940)
- `next(e)` returns `isError` and, for edits, `structuredPatch` and `originalFile` (:20887-20900, :30773, :32049)
- `agent.report` fires when a run ends or is stopped (:6115-6139)
- `turn.complete` gives `durationMs`, `usage` and an end `reason` (:21823-21914)
- `session.send`/`session.receive` deliver and filter peer messages (:4079, :6757-6795)

## Goals / Non-Goals

**Goals:**
- One place (a single hooks module) enforces every coordination rule, so no role prompt can break it.
- Nothing in loom trusts what an agent says about itself: identity, delivery and timing all come from the engine.

**Non-Goals:**
- Locking ranges inside a file. Claims are whole files.
- Coordinating across separate Claude Code sessions. One session is one swarm.
- Network services, databases or anything outside the mod and the project's `.loom/` folder.
- Voting, consensus or named topologies.

## Architecture

```
 agent tool call
      |
      v
 +-----------------------------------------------+
 | gate  (tool.call)                              |
 |  identify agent (agentId -> role, worktree)    |
 |  write?  claim free or ours?    else DENY      |
 |          version current?       else DENY+diff |
 |          check threw?           DENY (fail closed)
 +-----------------------------------------------+
      | allowed
      v
   next(e)  --->  result
      |
      +-- read ok:  record last-seen version + hash
      +-- write ok: take/refresh claim, bump version,
      |             queue diff notice for worktree peers
      +-- error:    metrics + error log, version unchanged
      v
 notices delivered on the agent's next tool result (result context)
```

Module layout: `gate` (claims and versions), `messaging` (announce, direct, role sends, notice queue), `roster` (spawn hook, shared rules block), `metrics` (turn and agent accounting), `errors`, `log` (JSONL writer), `pane` (ui.render hooks and tabs). Each is a plain module imported by one `register`.

## Decisions

The spike (`spike/FINDINGS.md` on branch `spike-coordination-api`, Claude Code 2.1.340) settled the open API questions; each is cited as Q1-Q9.

### Claims live in a module-level map, mirrored to `$.state`
One module instance serves the main conversation and every subagent (Q1), and a synchronous check-and-claim with no `await` inside it never interleaved in 20 races (Q2). So the claim table is a module-level `Map` keyed by worktree and path, checked and set in one synchronous step. After each change it is copied to `$.state`, which feeds the pane and lets a hot reload restore the table, since module variables start over on reload. `$.state`'s `ifVersion` is not used for claims: the spike showed compare-and-set alone let all three racers "win" (Q2).

### Claim on first successful write, released three ways
No explicit "claim" tool: the first allowed write claims the file. Release is explicit (`loom_release`), on idle timeout (default 120 s, checked by `$.clock`), or when the holder's `agent.report` fires. Every claim records its last write time, so the timeout really runs. A timeout that is only advertised is a known failure in the surveyed toolkit.

### Versions use content hashes as the ground truth
Each tracked file keeps `{version, hash, lastWriter}` in a module-level map, mirrored to `$.state` like the claims. Before an edit, the gate hashes the file on disk. A mismatch with the recorded hash means an outside change (by hand, git or Bash), so the version is bumped with writer `outside`.

### Deny in `tool.call`
`tool.call` fires before `tool.check`, and a deny there reaches the agent as loom's reason alone. A `tool.check` deny mixes in other plugins' names (Q6). So the gate denies, and records results, in one `tool.call` hook. Loom never answers `tool.check`, which leaves permissions to Claude Code and other mods.

### Notices ride on the next tool result
Worktree notices queue per agent and are attached to that agent's next tool result as `context`. This reached the model 5 of 5 times (Q3). Notices are worded as plain facts ("src/a.ts is now v5, changed by tester#2: <diff>"), not commands. Several writes to one file before delivery become one notice carrying the combined diff. If an agent makes no tool call for a while, its queue is not flushed; the stale-edit denial covers that case.

### Messages use `session.send`
Announcements, direct and role-addressed messages go by `$.session.send`, which reached foreground, background and plugin-spawned agents mid-turn, 5 of 5 each (Q4). The sender gets each recipient's `isDelivered` and `reason`. Loom's verbs (`loom_release`, `loom_announce`, `loom_send`, `loom_inbox`) are plugin tools from `$.tool.register`. They appear as `mcp__loom__<name>`, and the answering hook sees the caller's `agentId` (Q5).

### Roles are agent files; shared rules go in the task prompt at spawn
The 64 roles are `agents/<role>.md` files with frontmatter for model and tools. An `agent.spawn` hook appends the shared rules block to the task prompt. The spawn input has no system-prompt field, and a file-defined agent quoted both its own system text and the appended rules (Q7). The hook only adds the block to loom roles, and only once. Spawn-guidance skills are generated from the role files by a script.

### Pane, and one quiet line per spawn in the main chat
One pane, `loom`, drawn by a `ui.render` hook on `Pane`, with tabs as buttons over a scrolling Box. In the main chat, subagent rows (`ToolUse` for Agent, `ToolGroup`, `Spinner`, task-notification `UserMessage`, `AgentRow`) are redrawn as one quiet line each. Whether an empty Box removes a row entirely could not be checked headless (Q8), so the one-line stub is the design. Removal is a later option once the owner confirms it visually; the manual steps are in the spike README. `session.receive` records a peer message addressed to the main conversation in the Mailbox and passes it on, so main still receives it (consuming it would hide it from main). The `Spinner` row cannot be redrawn per subagent: its props are only `word`, `message`, `suffix` and `mode` of the main turn, with no agent id, so loom leaves it alone and subagent progress shows in the one-line `ToolUse`/`AgentRow` stubs. `agent.report` is never consumed, so results always reach the main conversation.

### Loom keeps its own agent registry
`$.agent.list()` is already empty at a subagent's `turn.complete` (Q9). So loom keeps a registry keyed by `agentId` with role (`type`), worktree (`cwd`), model, start time, last `AgentInfo.cost.usd` and token counts. It refreshes an entry from `$.agent.list()` at most once a second per agent, from `tool.call` and `agent.spawn`. The registry is the source for worktree scoping, metrics and the pane.

### Metrics from engine events
Turn records come from `turn.complete` (`agentId`, `durationMs`, `usage`, `reason`). Tool timing comes from the gate's own clock around `next(e)`. Per-agent cost comes from the registry's last `AgentInfo.cost.usd` (Q9), and session cost from `$.session.usage().cost`; both are labelled as estimates. Records hold identifiers, counts, durations and costs only.

### Logs are JSONL under `.loom/logs/`, written by one serial writer
`$.fs` has no append (Q9). So loom buffers records in memory and one writer flushes them in order, one write at a time, at most once a second and at session end. Each flush rewrites the current part file, `.loom/logs/<sessionId>.<part>.jsonl`, from the buffer. A new part starts at 1 MiB, which keeps each rewrite small and well under `$.fs`'s 4 MiB read limit. Record types: `turn`, `agent`, `tool`, `claim`, `deny`, `message`, `error`, `session`. Loom adds `.loom/` to `.git/info/exclude`. `$.store` keeps only rolling totals across sessions, because it holds at most 4 MiB. Loom's own faults also go to `$.ui.log(..., {to: 'debug'})`.

### Coexisting with other mods
Loom only tightens: it never turns another mod's deny into an allow. Hooks call `next(e)` unless loom is denying.

## Roster draft (64 roles)

Eight families of eight. Every role is spawnable any number of times. Tool codes: R = Read, Grep and Glob; W = Edit and Write; B = Bash; every role also gets loom's messaging tools. All roles run on haiku. This is a draft for the owner to edit.

### 1. Builders (write code; tools: R W B)

- `feature-builder`: implements a scoped feature
- `bugfixer`: fixes one reported bug at its root
- `refactorer`: restructures code without changing behaviour
- `api-builder`: adds or changes endpoints and handlers
- `ui-builder`: builds screens and components
- `migration-writer`: writes schema and data migrations after reading the old schema
- `config-editor`: changes configuration and settings files
- `dependency-updater`: upgrades a dependency and fixes the fallout

### 2. Testers (write and run tests; tools: R W B)

- `unit-tester`: writes unit tests for one module
- `integration-tester`: tests modules working together
- `e2e-tester`: drives the app end to end
- `test-fixer`: repairs failing or outdated tests
- `fuzzer`: hunts edge cases with generated inputs
- `regression-hunter`: writes tests that pin a fixed bug
- `coverage-checker`: finds untested paths and fills them
- `perf-tester`: writes and runs benchmarks

### 3. Reviewers (read only; tools: R)

- `code-reviewer`: reviews a diff for correctness
- `security-reviewer`: looks for vulnerabilities
- `perf-reviewer`: looks for slow paths
- `api-reviewer`: checks interfaces and contracts
- `accessibility-reviewer`: checks UI accessibility
- `naming-reviewer`: checks names and readability
- `diff-reviewer`: checks a change touches everything it must
- `spec-checker`: checks code against a spec or plan

### 4. Researchers (read only, may search the web; tools: R (+web))

- `code-searcher`: finds where things are
- `call-tracer`: traces callers and callees
- `dependency-mapper`: maps what depends on what
- `doc-reader`: reads project and library docs
- `web-researcher`: answers from public sources
- `log-reader`: digs through logs and output
- `history-digger`: reads git history and blame
- `schema-reader`: reads database schemas and data models

### 5. Debuggers (run, read, small edits; tools: R W B)

- `repro-builder`: builds a minimal reproduction
- `bisector`: finds the change that broke something
- `stack-tracer`: explains a stack trace
- `flaky-hunter`: finds why a test is flaky
- `env-checker`: checks environment and setup
- `error-explainer`: explains an error and its cause
- `crash-analyst`: analyses crashes and dumps
- `leak-hunter`: finds memory and resource leaks

### 6. Writers (docs and prose; tools: R W)

- `doc-writer`: writes or updates docs for a change
- `readme-writer`: maintains READMEs
- `changelog-writer`: writes changelog entries
- `comment-writer`: adds why-comments where needed
- `commit-writer`: drafts commit messages
- `api-doc-writer`: documents an API surface
- `tutorial-writer`: writes how-to guides
- `release-noter`: writes release notes

### 7. Build and ops (build, CI, tooling; tools: R W B)

- `build-fixer`: fixes a broken build
- `ci-fixer`: fixes CI failures
- `lint-fixer`: fixes lint findings
- `type-fixer`: fixes type errors
- `packager`: packages and versions releases
- `script-writer`: writes project scripts
- `container-writer`: writes container files
- `infra-writer`: writes infrastructure config

### 8. Coordinators (plan and combine; tools: R (+messaging))

- `planner`: breaks a goal into steps
- `task-splitter`: splits work so agents don't collide
- `integrator`: combines several agents' results
- `conflict-resolver`: settles overlapping changes
- `summariser`: summarises a swarm's output
- `estimator`: estimates effort and risk
- `verifier`: checks claimed work was really done
- `cleaner`: finds dead code and leftovers

## Risks / Trade-offs

- [Bash writes bypass claims] → Hash checks catch them as outside changes before the next edit. Bash is not blocked, and roles without B cannot run it.
- [Idle timeout releases a claim mid-task] → The default is 120 s and configurable. The denial for a released-then-retaken file tells the original holder to re-read.
- [Notices bloat agent context] → Notices are batched per file, and diffs over a size limit are cut to a summary plus a re-read instruction.
- [64 roles crowd the main conversation's agent list] → Spawn-guidance skills narrow the choice. Role descriptions are kept to one line.
- [Engine changes between builds] → Loom records the build it was tested on and warns at `session.start` when it differs.
- [Winning Writes did not create files in the spike's headless run (cause unconfirmed, likely permissions)] → The integration run (task 8.1) checks that allowed writes land, interactively and headless.
- [Hot reload wipes module state] → Claims and versions are restored from the `$.state` mirror at `session.start`.
- [Too many simultaneous agents] → The engine's cap (20 by default) applies. The pane shows peak concurrency.

## Open Questions

- Idle timeout default: 120 s is a guess. Tune it from the metrics after real runs.
- Diff size limit for notices: tune it after real runs.
