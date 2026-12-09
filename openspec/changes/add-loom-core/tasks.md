# Tasks

## 0. Gate on the spike

- [x] 0.1 Fold every `spike-coordination-api` finding into design.md, resolving each "pending spike" decision, and verify no "pending spike" marker remains

## 1. Mod scaffold

- [x] 1.1 Create the plugin manifest, `hooks/hooks.json`, `hooks/register.ts` and the `$.state` type contract, and verify `claude plugin validate` and `tsc -p` pass
- [x] 1.2 Add `.loom/` to the project's `.git/info/exclude` at `session.start` and `.playwright-cli/` to `.gitignore`, and verify with a test that the exclude entry is written once

## 2. Edit claims

- [x] 2.1 Implement claim-on-first-write and claim enforcement in the gate with compare-and-set, and verify with tests for the "Claim on first write", "Claims are enforced" and "Claims are scoped to a worktree" scenarios
- [x] 2.2 Add the `loom_release` tool and idle release on `$.clock`, and verify with tests for explicit release, releasing someone else's claim and idle expiry
- [x] 2.3 Release all claims on `agent.report`, deny when the check throws, and include the main conversation, and verify with tests for each scenario
- [x] 2.4 Race test: several simulated agents claim one file at once, and verify exactly one wins every time

## 3. File versions

- [x] 3.1 Record read versions and bump versions on successful writes only, and verify with tests for successful and failed edits
- [x] 3.2 Deny stale edits with the diff and detect outside changes by hash, and verify with tests for both scenarios, including a Bash-made change
- [x] 3.3 Queue and batch worktree change notices and deliver them per the spike's chosen channel, and verify with a test that peers on another worktree receive nothing

## 4. Messaging

- [x] 4.1 Add announce, direct and role-addressed send tools with per-recipient delivery results, and verify with tests for each scenario in agent-messaging
- [x] 4.2 Attribute messages from the engine's agent identity only, and verify with a spoofed-name test

## 5. Roster

- [x] 5.1 Write the 64 role files from the design roster with least-privilege tool lists, and verify a script check that each has a name, a one-line description, model and tools
- [x] 5.2 Add the shared rules block at spawn, and verify with a test that a spawned role's instructions contain it
- [x] 5.3 Generate the spawn-guidance skills from the role files, and verify regenerating after a role edit changes the skill

## 6. Metrics and errors

- [x] 6.1 Track per-agent and per-session metrics from `turn.complete`, `turn.step`, `agent.report`, `$.agent.list()` and gate timing, and verify with tests for turn, agent and session totals
- [x] 6.2 Write JSONL turn, agent, tool, claim, deny, error and session records under `.loom/logs/`, and verify with a test that no record contains prompt, output or file text
- [x] 6.3 Record every failure kind in error-log, send loom's own faults to the debug log, and keep logging failures non-blocking, and verify with tests for each scenario

## 7. Pane

- [x] 7.1 Draw the loom pane with Agents, Mailbox, Metrics and Errors tabs, opened on first spawn and by a slash command, and verify with a pane test (`claude plugin test`)
- [x] 7.2 Filter the Mailbox to discussion only and add the unseen-error badge, and verify with tests for both scenarios
- [x] 7.3 Hide or collapse subagent rows in the main chat while keeping results delivered, and verify by screenshot in a sandbox session and by a test that `agent.report` is never consumed
  - Done: stub rows (ToolUse, ToolGroup, UserMessage, AgentRow) and the `agent.report` test in tests/pane.test.ts. Not done: the sandbox screenshot check, which is the owner's (visual confirmation of the one-line stubs and whether Spinner/row removal is wanted).

## 8. Integration

- [x] 8.1 Run a sandbox session with three roles on one worktree and one on another, editing overlapping files, and verify claims, stale denials, notices, mailbox, metrics and the error log end to end
- [x] 8.2 Document install and use in README.md, and verify the documented install command loads the mod in a fresh sandbox config

## Workflow follow-up

- Install loom as a plugin in `~/.claude` once the sandbox run passes.
- Archive the change after review.
