## ADDED Requirements

### Requirement: No acknowledgement traffic
The loom rules SHALL tell agents to reply only to object, correct or answer a question, never to agree or acknowledge, and SHALL NOT require a reply before editing a file named in a peer's plan.

#### Scenario: Rules text
- **WHEN** a loom role is spawned
- **THEN** its rules say posts arrive as notices, that loom_send or kind=question makes a peer act now, and that agreement is not posted

### Requirement: A spawned loom agent is planned for
Loom SHALL post a plan for each newly spawned or forked loom agent, from that agent, with the spawn description and the head of the task as text and the paths the task names as files, and SHALL NOT post it again when the agent is resumed. The plan SHALL reach peers as a notice and wake nobody. An agent without a plan SHALL still be refused non-loom tools until it posts one.

#### Scenario: First tool not refused
- **WHEN** a loom agent is spawned with a task naming src/math.js
- **THEN** the hive holds one plan from it listing src/math.js and its first tool is allowed

### Requirement: Coordination is measured against plain subagents
The change SHALL be accepted only if, in a benchmark, loom matches or beats plain subagents on correctness and loses on turns, wall time and cost by no more than 10%.

#### Scenario: Benchmark gate
- **WHEN** the benchmark runs the same task with loom and with plain subagents
- **THEN** the report shows correctness, turns, wall time and cost for both and states pass or fail
