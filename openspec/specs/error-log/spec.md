# error-log Specification

## Purpose

Records every failure in a loom swarm in one place so the user can see what went wrong, where and in which agent.

## Requirements

### Requirement: Failures are recorded
The system SHALL record turns ending in error, abort or refusal; agents that fail or are stopped; tool calls that return errors; model API errors by kind (rate limit, overload, server, auth, billing, invalid request, unknown); compactions; and faults in loom's own hooks or pane.

#### Scenario: Failed agent
- **WHEN** a loom agent's run fails
- **THEN** an error record with time, agent role and instance, worktree, kind and message is written

### Requirement: Error records on disk
The system SHALL append each error record to the session log under `.loom/logs/`, and also send loom's own faults to Claude Code's debug log.

#### Scenario: Hook fault
- **WHEN** a loom hook throws
- **THEN** the fault is in the session log and in the debug log

### Requirement: Errors tab
The pane's Errors tab SHALL list the session's errors newest first, with counts by kind, and the pane SHALL show an error count badge while any are unseen.

#### Scenario: Badge
- **WHEN** a new error is recorded while the Errors tab is not open
- **THEN** the tab shows an unseen-error count

### Requirement: Logging never blocks work
A failure to write the log SHALL NOT fail or deny the agent's tool call; it SHALL be reported once in the debug log and the Errors tab.

#### Scenario: Disk write fails
- **WHEN** the log file cannot be written
- **THEN** agents continue, and loom reports the logging failure once
