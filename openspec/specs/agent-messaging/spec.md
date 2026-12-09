# agent-messaging Specification

## Purpose

Lets subagents share findings and questions with each other while they work, across worktrees, without flooding anyone with edit traffic.

## Requirements

### Requirement: Swarm announcements
The system SHALL let an agent post an announcement that reaches every other live agent in the session, in any worktree.

#### Scenario: Announcement across worktrees
- **WHEN** agent A in worktree X announces "login.ts returns 500 on empty password"
- **THEN** live agents in every worktree receive it, attributed to A's role and instance

### Requirement: Direct and role-addressed messages
The system SHALL let an agent message one agent instance, or every live instance of a role, optionally limited to one worktree.

#### Scenario: Message to a role
- **WHEN** agent A sends a message to role `tester` in worktree X
- **THEN** every live `tester` instance in worktree X receives it and no other agent does

#### Scenario: Message to a gone agent
- **WHEN** agent A messages an instance that has ended
- **THEN** A is told the message was not delivered and why

### Requirement: Honest delivery results
The system SHALL report, for each send, which recipients the message was delivered to and which it was not, with the reason, and SHALL NOT report a recipient count as delivered.

#### Scenario: Partial delivery
- **WHEN** an announcement reaches three agents and one refuses it
- **THEN** the sender is told three delivered, one not, with the refusal reason

### Requirement: Sender identity comes from the engine
The system SHALL attribute every message to the sending agent identified by Claude Code, never to a name the agent supplies.

#### Scenario: Spoofed name ignored
- **WHEN** an agent posts with text claiming to be another role
- **THEN** the message is attributed to its real role and instance

### Requirement: Worktree notices stay out of discussion
The system SHALL keep claim, release and change notices on the worktree scope only, separate from announcements and direct messages.

#### Scenario: Claim traffic not in the mailbox
- **WHEN** an agent takes and releases a claim
- **THEN** the notices reach its worktree peers and do not appear as announcements

### Requirement: Hive posts replace announcements
A post SHALL be stored in the hive and delivered at once to every other live loom agent in any worktree; a reply SHALL also be delivered to the author of the post it answers.

#### Scenario: Plan reaches peers
- **WHEN** feature-builder#1 posts a plan while code-reviewer#1 is live
- **THEN** code-reviewer#1 receives it with its id and how to reply

#### Scenario: Threaded reply
- **WHEN** code-reviewer#1 replies to post 12
- **THEN** the author of post 12 receives the reply and the hive shows it under post 12
