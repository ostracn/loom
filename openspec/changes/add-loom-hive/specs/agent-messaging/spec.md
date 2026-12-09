# Spec Delta

## ADDED Requirements

### Requirement: Hive posts replace announcements
A post SHALL be stored in the hive and delivered at once to every other live loom agent in any worktree; a reply SHALL also be delivered to the author of the post it answers.

#### Scenario: Plan reaches peers
- **WHEN** feature-builder#1 posts a plan while code-reviewer#1 is live
- **THEN** code-reviewer#1 receives it with its id and how to reply

#### Scenario: Threaded reply
- **WHEN** code-reviewer#1 replies to post 12
- **THEN** the author of post 12 receives the reply and the hive shows it under post 12

## REMOVED Requirements

### Requirement: loom_announce
**Reason**: replaced by loom_post. **Migration**: use loom_post with kind finding.
