# agent-roster Specification

## Purpose

Defines loom's 64 specialised agent roles and how the main conversation chooses which to spawn.

## Requirements

### Requirement: Sixty-four distinct roles
The system SHALL ship 64 agent roles, each with its own name, purpose, prompt, tool list and model, all on haiku unless a role states otherwise.

#### Scenario: Roles are listed
- **WHEN** loom is installed
- **THEN** 64 loom roles appear in the session's agent types, each with a one-line description

### Requirement: Any number of instances
The system SHALL allow any role to be spawned any number of times, each spawn being a separate instance with its own claims and versions.

#### Scenario: Two instances of a role
- **WHEN** the main conversation spawns `refactorer` twice
- **THEN** each instance has its own identity and cannot edit a file the other holds

### Requirement: Shared rules block
The system SHALL add one shared block of loom rules (claims, re-reading on denial, release, announcing) to every loom role at spawn, so the rules are written once.

#### Scenario: Rules present at spawn
- **WHEN** any loom role is spawned
- **THEN** its instructions include the current shared rules block

### Requirement: Least tools per role
The system SHALL give each role only the tools its purpose needs; roles that only read SHALL NOT have write tools.

#### Scenario: Read-only role cannot write
- **WHEN** a reviewer-family role tries to edit a file
- **THEN** the edit is unavailable to it

### Requirement: Spawn guidance for the main conversation
The system SHALL ship skills that tell the main conversation which role to spawn for which kind of work, generated from the role definitions so they cannot disagree with them.

#### Scenario: Guidance matches roles
- **WHEN** a role is renamed or its tools change
- **THEN** the regenerated guidance reflects the change
