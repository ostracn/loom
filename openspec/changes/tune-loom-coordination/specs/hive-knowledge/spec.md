## ADDED Requirements

### Requirement: No acknowledgement traffic
The loom rules SHALL tell agents to reply only to object, correct or answer a question, never to agree or acknowledge, and SHALL NOT require a reply before editing a file named in a peer's plan.

#### Scenario: Rules text
- **WHEN** a loom role is spawned
- **THEN** its rules say posts arrive as notices, that loom_send or kind=question makes a peer act now, and that agreement is not posted

### Requirement: Coordination is measured against plain subagents
The change SHALL be accepted only if, in a benchmark, loom matches or beats plain subagents on correctness and loses on turns, wall time and cost by no more than 10%.

#### Scenario: Benchmark gate
- **WHEN** the benchmark runs the same task with loom and with plain subagents
- **THEN** the report shows correctness, turns, wall time and cost for both and states pass or fail
