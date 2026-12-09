## 1. Archive

- [x] 1.1 Archive add-loom-core and add-loom-hive so their specs land in openspec/specs

## 2. Code

- [x] 2.1 gate.post: notices for non-question posts, send only for questions, Mailbox record kept
- [x] 2.2 Post body: reply invitation for questions only
- [x] 2.3 rules.ts: drop reply-before-editing, add the wake rule
- [x] 2.4 Metrics: wakes and turnsPerAgent in the session record and the Metrics tab
- [x] 2.5 Export isTeammateRefusal and unit-test thrown and deny strings
- [x] 2.6 Update tests and add tests for notices, sends, wakes and turnsPerAgent

## 3. Docs and proof

- [x] 3.1 README: remove duplicated bullets, state the wake rule
- [x] 3.3 Auto-plan on spawn and fork, shorter rules, benchmark prompt stays in the current directory
- [ ] 3.2 Benchmark in bench/ comparing loom with plain subagents on correctness, turns, wall time and cost
