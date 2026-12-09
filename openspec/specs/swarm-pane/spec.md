# swarm-pane Specification

## Purpose

Shows the swarm in a pane beside the main chat and keeps subagent activity out of the chat itself.

## Requirements

### Requirement: Docked pane
The system SHALL show a loom pane docked beside the main chat in the regular Claude Code terminal screen, opened automatically when the first loom agent spawns and on demand by a slash command.

#### Scenario: Pane opens on first spawn
- **WHEN** the first loom agent of a session spawns and the terminal is wide enough
- **THEN** the loom pane appears beside the chat

### Requirement: Tabs
The pane SHALL have Agents, Mailbox, Metrics and Errors tabs, and SHALL update live as agents act.

#### Scenario: Agents tab
- **WHEN** agents are running
- **THEN** the Agents tab lists each instance with role, worktree, status, current turn, tokens, cost and elapsed time

### Requirement: Mailbox shows discussion only
The Mailbox tab SHALL show announcements and direct or role-addressed messages, and SHALL NOT show claim, release or change notices.

#### Scenario: Claim traffic hidden
- **WHEN** an agent claims and releases a file and another agent announces a finding
- **THEN** the Mailbox shows only the announcement

### Requirement: Subagent activity leaves the main chat
The system SHALL keep subagent spawns, progress and inter-agent messages out of the main chat, showing at most one quiet line per spawn there, with the detail in the pane. The subagent's final result SHALL still reach the main conversation's model.

#### Scenario: Spawn in the main chat
- **WHEN** the main conversation spawns three loom agents
- **THEN** the main chat shows no more than one line per spawn and the pane shows the agents

#### Scenario: Result still delivered
- **WHEN** a loom agent finishes
- **THEN** the main conversation receives its result even though its rows are hidden

### Requirement: Swarm view
The pane SHALL open on a Swarm view showing the agent tree with status, current activity, claims, cost and turns, and the newest conversation lines, with Hive, Metrics and Errors as further tabs reachable by keys 1 to 4.

#### Scenario: Agents talking
- **WHEN** one agent posts a plan and another replies
- **THEN** the Swarm view shows both lines, the reply under the plan

### Requirement: Quiet main chat
The main chat SHALL show no loom teammate protocol messages and at most one line per message of loom spawns.

#### Scenario: Three spawns
- **WHEN** main spawns three loom agents in one message
- **THEN** the chat shows one loom line for them and no idle-notification rows
