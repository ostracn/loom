# Design

## Context

Loom is a Claude Code mod: one hooks module, agent role files and skills, loaded by Claude Code 2.1.340 or later. The specs in this change define the behaviour; this file covers how. Decisions marked **(pending spike)** depend on `spike-coordination-api` and are revised once it reports.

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
 | gate  (tool.check or tool.call, pending spike) |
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
 notices delivered on the agent's next tool result
 (result context; fallback session.send)  -- pending spike
```

Module layout: `gate` (claims and versions), `messaging` (announce, direct, role sends, notice queue), `roster` (spawn hook, shared rules block), `metrics` (turn and agent accounting), `errors`, `log` (JSONL writer), `pane` (ui.render hooks and tabs). Each is a plain module imported by one `register`.

## Decisions

### Claims and versions live in `$.state` under compare-and-set
Every claim and version change is one `$.state.set` with `ifVersion`; on a version conflict the gate re-reads and re-checks. This is correct whether or not all agents share one module instance. If the spike shows one shared instance (Q1, Q2), an in-memory map in front of `$.state` removes the read cost. Alternative: a lock file on disk, as in the surveyed toolkit. It's slower and leaves stale locks after a crash.

### Claim on first successful write, released three ways
No explicit "claim" tool: the first allowed write claims the file. Release is explicit (`loom_release`), on idle timeout (default 120 s, checked by `$.clock`), or when the holder's `agent.report` fires. Every claim records its last write time, so the timeout really runs. A timeout that is only advertised is a known failure in the surveyed toolkit.

### Versions use content hashes as the ground truth
Each tracked file keeps `{version, hash, lastWriter}`. Before an edit, the gate hashes the file on disk. A mismatch with the recorded hash means an outside change (by hand, git or Bash), so the version is bumped with writer `outside`. This catches shell-command writes the gate never saw as edits.

### Deny point (pending spike, Q6)
`tool.check` also receives `agentId` and is designed for verdicts. `tool.call` sees results. The plan is to deny in `tool.check` (if it shows the reason to the model) and record in `tool.call`. If `tool.check` cannot carry a reason, both happen in `tool.call`.

### Notices ride on the next tool result (pending spike, Q3, Q4)
Worktree notices queue per agent and attach to that agent's next tool result as `context`. If the spike shows `context` from `tool.call` doesn't reach the model, they go by `session.send`. Announcements and direct messages always use `session.send`, and each send's `isDelivered`/`reason` is reported per recipient. Notices are batched per file: several writes to one file before delivery become one notice carrying the combined diff.

### Roles are agent files plus a spawn hook (pending spike, Q7)
The 64 roles are `agents/<role>.md` files with frontmatter for model and tools. An `agent.spawn` hook appends the shared rules block. If the spike shows spawn-time prompt changes don't apply to file-defined agents, loom builds each prompt as role text plus the rules block and registers the roles with `$.agent.register`. Spawn-guidance skills are generated from the role files by a script, so they cannot disagree with them.

### Pane and hiding (pending spike, Q8)
One pane, `loom`, drawn by a `ui.render` hook on `Pane`, with tabs as buttons over a scrolling Box. Subagent rows in the main chat (`ToolUse` for Agent, `ToolGroup`, `Spinner`, task-notification `UserMessage`) are redrawn as one quiet line, or removed if the spike shows that is possible. `session.receive` consumes inter-agent messages addressed to the main conversation and shows them in the Mailbox. `agent.report` is never consumed, so results always reach the main conversation.

### Metrics from engine events, kept by loom
Live counters sit in `$.state` and feed the pane. Turn records come from `turn.complete` (`durationMs`, `usage`, `reason`). Agent records come from `$.agent.list()` and `agent.report`, and tool timing from the gate's own clock around `next(e)`. Cost is `$.session.usage().cost` plus the per-agent cost field (name pending spike, Q9), labelled as an estimate. Records hold identifiers, counts, durations and costs only.

### Logs are JSONL under `.loom/logs/` (pending spike, Q9)
There is one file per session, `.loom/logs/<session-id>.jsonl`, with record types `turn`, `agent`, `tool`, `claim`, `deny`, `error` and `session`. Loom adds `.loom/` to `.git/info/exclude`. `$.store` keeps only rolling totals across sessions, because it holds at most 4 MiB. Loom's own faults also go to `$.ui.log(..., {to: 'debug'})`.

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
- [Too many simultaneous agents] → The engine's cap (20 by default) applies. The pane shows peak concurrency.

## Open Questions

- Idle timeout default: 120 s is a guess. Tune it from the metrics after real runs.
- Diff size limit for notices: tune it after real runs.
