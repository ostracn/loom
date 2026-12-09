## ADDED Requirements

### Requirement: Wakes and turns per agent
The system SHALL count wakes, the sends that went to a teammate rather than main, per agent and per session, and SHALL report turnsPerAgent, the turns of non-main agents divided by their number, in the session record and the pane's Metrics tab.

#### Scenario: Notice is not a wake
- **WHEN** an agent posts a plan and then a question to three live peers
- **THEN** the session's wakes are 3 and turnsPerAgent averages the subagents' turns only
