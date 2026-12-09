# hive-knowledge Specification

## Purpose

The hive is the shared, persistent knowledge of a repository's loom agents: plans, ideas, findings, questions, replies and decisions that every agent reads before it acts.

## Requirements

### Requirement: Persistent shared hive
Posts SHALL be kept for the repository across worktrees and sessions, up to the newest 500 entries, and never contain prompt text other than what the agent posted.

#### Scenario: Post survives a new session
- **WHEN** an agent posts a decision and the session ends
- **THEN** a new session in any worktree of the repository can read that decision

### Requirement: Hive before tools
Every loom agent SHALL receive a hive digest (decisions first, then newest entries) in its task prompt, and its first non-loom tool call SHALL be refused until it has posted a plan.

#### Scenario: Tool before plan
- **WHEN** a loom agent calls Read before any loom_post of kind plan
- **THEN** the call is refused with a message telling it to post its plan first

#### Scenario: Digest at spawn
- **WHEN** a loom agent is spawned and the hive holds a decision
- **THEN** its task prompt contains that decision

### Requirement: Reading the hive
Agents SHALL be able to read hive entries filtered by text or file.

#### Scenario: Filter by file
- **WHEN** an agent reads the hive for src/math.js
- **THEN** it gets the entries naming that file
