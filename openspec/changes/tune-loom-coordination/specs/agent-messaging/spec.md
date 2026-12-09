## MODIFIED Requirements

### Requirement: Hive posts replace announcements
A post SHALL be stored in the hive and made visible to every other live loom agent in any worktree. A post of kind question SHALL be sent at once and wake its recipients; every other kind (plan, idea, finding, decision, reply) SHALL be delivered as a loom notice on each recipient's next tool result and SHALL NOT wake anyone. A reply SHALL be marked for the author of the post it answers, as a notice. A post body SHALL invite a reply only when it is a question.

#### Scenario: Plan reaches peers
- **WHEN** feature-builder#1 posts a plan while code-reviewer#1 is live
- **THEN** code-reviewer#1 gets a notice with the plan and its id on its next tool result and no message is sent to it

#### Scenario: Question wakes
- **WHEN** feature-builder#1 posts a question while code-reviewer#1 is idle
- **THEN** the question is sent to code-reviewer#1 with how to reply

#### Scenario: Threaded reply
- **WHEN** code-reviewer#1 replies to post 12
- **THEN** the author of post 12 gets a notice marked as a reply to their post, no send is made, and the hive shows the reply under post 12

## ADDED Requirements

### Requirement: Main is not woken by posts
The system SHALL give the main conversation a notice only for decisions, questions and replies to its own posts, on its next tool result, and SHALL NOT wake it for any post.

#### Scenario: Finding does not reach main
- **WHEN** an agent posts a finding
- **THEN** main receives nothing
