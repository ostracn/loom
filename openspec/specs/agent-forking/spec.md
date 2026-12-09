# agent-forking Specification

## Purpose

Loom agents can hand research or side work to child agents, a roster role or a copy of themselves, within the host's nesting limit.

## Requirements

### Requirement: Fork a child
A loom agent SHALL be able to spawn a child agent of a named role or a fork of itself; the child runs under the parent and gets the loom rules and hive digest.

#### Scenario: Child of a role
- **WHEN** feature-builder#1 forks a researcher with a task
- **THEN** a researcher instance starts as its child and the pane shows it under feature-builder#1

#### Scenario: Past the depth limit
- **WHEN** an agent at the host's maximum depth forks
- **THEN** the tool result carries the host's refusal and nothing is spawned
