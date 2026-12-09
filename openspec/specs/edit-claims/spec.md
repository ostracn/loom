# edit-claims Specification

## Purpose

Decides which agent may write which file in a worktree, so two agents never edit the same file at once.

## Requirements

### Requirement: Claim on first write
The system SHALL give an agent a claim on a file when that agent's first write to the file is allowed. One agent MAY hold claims on many files at once.

#### Scenario: First edit takes the claim
- **WHEN** agent A edits `src/a.ts` and no one holds a claim on it
- **THEN** the edit proceeds and A holds the claim on `src/a.ts`

#### Scenario: One agent, many files
- **WHEN** agent A edits `src/a.ts` and then `src/b.ts`
- **THEN** A holds claims on both files

### Requirement: Claims are enforced
The system SHALL deny any write by another agent to a file under an active claim. The denial SHALL name the holder's role and instance and say when the claim was last used. Writes include Edit, Write, MultiEdit and NotebookEdit.

#### Scenario: Second writer is blocked
- **WHEN** agent A holds the claim on `src/a.ts` and agent B tries to edit it
- **THEN** B's edit is denied with a reason naming A, and the file is unchanged

#### Scenario: Holder keeps writing
- **WHEN** agent A holds the claim on `src/a.ts` and edits it again
- **THEN** the edit proceeds

### Requirement: Claims are scoped to a worktree
The system SHALL key claims by worktree and file path, so the same relative path in two worktrees can be claimed by two agents.

#### Scenario: Same path, different worktrees
- **WHEN** agent A in worktree X holds `src/a.ts` and agent B in worktree Y edits its own `src/a.ts`
- **THEN** B's edit proceeds

### Requirement: Explicit release
The system SHALL let an agent release a claim it holds by calling a release tool with the file path. The release SHALL take effect at once. An agent SHALL NOT be able to release another agent's claim.

#### Scenario: Release frees the file
- **WHEN** agent A releases `src/a.ts`
- **THEN** agent B's next edit to `src/a.ts` proceeds and B takes the claim

#### Scenario: Releasing someone else's claim
- **WHEN** agent B calls release on `src/a.ts`, which A holds
- **THEN** the call fails with a reason and A keeps the claim

### Requirement: Idle release
The system SHALL release a claim automatically when its holder has not written to that file for the idle timeout (default 120 seconds, configurable).

#### Scenario: Idle claim expires
- **WHEN** agent A holds `src/a.ts` and makes no write to it for longer than the idle timeout
- **THEN** the claim is released and a release notice goes to the worktree

### Requirement: Release when the holder ends
The system SHALL release every claim an agent still holds when that agent's run ends, fails or is stopped.

#### Scenario: Agent finishes with claims held
- **WHEN** agent A ends while holding claims on two files
- **THEN** both claims are released

### Requirement: Fail closed
The system SHALL deny a write when the claim check itself fails, rather than let the write through unchecked.

#### Scenario: Check error
- **WHEN** the claim check throws an error for an edit
- **THEN** the edit is denied with a reason saying loom could not verify the claim, and the error is logged

### Requirement: Main conversation takes part
The system SHALL treat the main conversation as an agent with its own claims, so a subagent cannot overwrite a file the main conversation is editing, and the reverse.

#### Scenario: Main conversation blocked by a subagent's claim
- **WHEN** a subagent holds `src/a.ts` and the main conversation edits it
- **THEN** the main conversation's edit is denied with a reason naming the holder
