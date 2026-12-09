# Spec Delta

## Purpose

Measures what each agent and each session costs and how long it takes, live in the pane and on disk for later analysis.

## ADDED Requirements

### Requirement: Per-agent metrics
The system SHALL track for each agent instance: role, model, worktree, start and end time, active time, turns, time per turn (each, mean, max), steps, input, output, cache-read and cache-write tokens, estimated cost, tool calls by tool, failed tool calls, tool time, claims taken, edits denied by claim, edits denied as stale, messages sent and received, and end status.

#### Scenario: Turn recorded
- **WHEN** an agent completes a turn
- **THEN** its turn count, turn duration and token and cost totals include that turn

### Requirement: Per-session totals
The system SHALL keep session totals of the same metrics plus agents spawned by role, peak concurrent agents, session wall time and rate-limit status.

#### Scenario: Session total
- **WHEN** three agents each cost $0.02
- **THEN** the session's agent cost is $0.06, shown alongside the main conversation's own cost

### Requirement: Metrics are written to disk
The system SHALL append one structured record per agent turn and per agent end to a per-session log under `.loom/logs/` in the project, and a session summary when the session ends, and SHALL keep `.loom/` out of git.

#### Scenario: Log survives the session
- **WHEN** a session with loom agents ends
- **THEN** its log file holds a record per turn, per agent and a session summary

### Requirement: No prompt or file content in metrics
Metric records SHALL NOT contain prompts, model output or file contents.

#### Scenario: Record contents
- **WHEN** a turn record is written
- **THEN** it holds identifiers, counts, durations and costs only

### Requirement: Costs are labelled as estimates
The pane and logs SHALL label costs as Claude Code's estimate, not the bill.

#### Scenario: Unknown price
- **WHEN** a model's price is unknown
- **THEN** its cost is shown as unknown rather than zero
