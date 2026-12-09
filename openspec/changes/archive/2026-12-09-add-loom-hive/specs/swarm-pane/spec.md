# Spec Delta

## ADDED Requirements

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
