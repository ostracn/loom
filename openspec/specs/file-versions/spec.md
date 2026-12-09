# file-versions Specification

## Purpose

Tracks the version of every file agents touch in a worktree, so no agent edits a file from a stale read and every agent learns what changed.

## Requirements

### Requirement: Versions advance on finished writes
The system SHALL keep a version number per file per worktree and increase it by one after each successful write by any agent. A failed write SHALL NOT change the version.

#### Scenario: Successful edit
- **WHEN** an agent's edit to `src/a.ts` at version 3 succeeds
- **THEN** `src/a.ts` is at version 4

#### Scenario: Failed edit
- **WHEN** an agent's edit to `src/a.ts` returns an error
- **THEN** the version is unchanged

### Requirement: Reads are recorded
The system SHALL record, for each agent, the version of each file it last read or wrote.

#### Scenario: Read records the version
- **WHEN** agent A reads `src/a.ts` at version 4
- **THEN** A's last-seen version of `src/a.ts` is 4

### Requirement: Stale edits are denied
The system SHALL deny an agent's edit to a file whose current version is newer than the agent's last-seen version. The denial SHALL include the versions and the diff since the agent's version, and tell the agent to re-read first.

#### Scenario: Edit after someone else's change
- **WHEN** agent A last saw `src/a.ts` at version 4, agent B has since written version 5, and A edits it
- **THEN** A's edit is denied with the 4-to-5 diff and a re-read instruction

#### Scenario: Edit after re-reading
- **WHEN** agent A re-reads `src/a.ts` at version 5 and edits it
- **THEN** the edit proceeds

### Requirement: Outside changes count
The system SHALL detect changes made outside loom-tracked writes (by hand, by git, or by shell commands) before each edit, by comparing the file's content hash with the last recorded one, and treat a mismatch as a new version.

#### Scenario: Hand edit between reads
- **WHEN** agent A read `src/a.ts` at version 4 and the user then edits the file by hand
- **THEN** A's next edit is denied as stale until A re-reads

### Requirement: Change notices to the worktree
The system SHALL send each successful write's diff, with the writer's role, instance and new version, to every other live agent on the same worktree, and to no agent elsewhere.

#### Scenario: Notice reaches worktree peers only
- **WHEN** agent A in worktree X writes `src/a.ts`
- **THEN** agents in worktree X receive the diff notice, and agents in worktree Y do not
