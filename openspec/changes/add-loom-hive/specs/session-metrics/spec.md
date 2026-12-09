# Spec Delta

## ADDED Requirements

### Requirement: Latency and cost effectiveness
Metrics SHALL report spawn-to-first-tool time, turn and tool time p50 and p95, time from a post to its first reply, cost per agent, per changed file and per post, and the cache hit rate, in the pane and the session record.

#### Scenario: Reply latency
- **WHEN** a plan is posted at t and first replied to at t+4s
- **THEN** the reply latency recorded for it is 4s
