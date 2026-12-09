## Context

`gate.post` sent each post through `message()`, which calls the host's session send for every live agent. A send to a teammate starts a turn for it. Notices (`NoticeQueue`) instead ride on a recipient's next tool result and cost no turn.

## Decisions

- Questions and direct messages keep the send path: the sender wants an answer now. Everything else uses `NoticeQueue.queueText` for each live peer in any worktree, as the broadcast did. The Mailbox record is still written so the pane feed and loom_inbox show every post. Alternative considered: a batch digest per tool call; rejected, the notice queue already batches per recipient.
- Main is not a notice recipient of ordinary posts (unchanged): decisions, questions and replies to its own posts only. It is marked as a Mailbox recipient for display.
- A wake is a successful send to a non-main agent, counted on the sender from the existing message event. Notices are not wakes.
- The reply-before-editing rule goes. Claims deny a second writer and versions deny stale edits, so the rule bought nothing but replies.
- `isTeammateRefusal(reason)` is exported from hooks/register.ts so the thrown and returned-deny refusal paths are testable without the host.

- Auto-plan: when a loom agent is spawned (agent.spawn hook, loom_fork), loom posts its plan: kind plan, text the spawn description plus the first 240 characters of the task before the rules block, files the paths the task names (at most 10). It is a notice like any post, wakes nobody, and marks the agent planned. Measured: a self-posted plan cost every agent a whole model call before its first tool. The plan gate stays only as a fallback for a loom agent with no plan (the auto-post failed). A resumed agent is not planned again. Rules are shortened: every line costs tokens in every agent.

- Claims are advisory (measured): an exclusive claim on a shared file caused 2 to 4 refusals per run, each followed by a message that woke the holder (26 agent calls against plain's 16). Now a second writer is let through with a one-line notice to both sides; the stale-read check is the safety net.
- Contract first (measured): main is told, through a 3-line prompt.compose section, to write the shared interface as a contract test before spawning agents whose work connects, to spawn them in one message, and to run them in the foreground when it needs all results. A main write to test/contract* or *.contract.test.* is posted as a decision. Main turns fell to a median of 2 (plain: 3.5 to 7).
- Tools by role (measured): main is not offered loom's tools, and each role's tool set lives in hooks/role-tools.ts (generated, checked by check:roles) and is enforced by a tool.offer hook, so the agent listing no longer prints 64 tool lists. Main's fixed context with loom fell from about 34.2k to 22.6k tokens, against plain's 18.0k.
- Benchmark fairness: in claude -p, a mod that registers any tool makes the session also load the account's claude.ai connector tools (about 5k tokens a call) that a plain -p session does not load. The bench passes --strict-mcp-config to both arms. Interactive sessions load the connectors either way.

## Results (2026-12-09, Haiku, 6 runs per arm, medians, same batch per fixture)

| fixture | pass plain/loom | cost plain -> loom | wall s plain -> loom | main turns plain -> loom |
|---|---|---|---|---|
| shop (separate files) | 1.00 / 1.00 | 0.0201 -> 0.0219 (+9%) | 59.6 -> 60.4 (+1%) | 7 -> 2 |
| contract (agents agree on an interface) | 1.00 / 1.00 | 0.0199 -> 0.0234 (+18%) | 56.6 -> 65.6 (+16%) | 3 -> 2 |
| shared (all edit one file) | 1.00 / 1.00 | 0.0200 -> 0.0222 (+11%) | 49.0 -> 55.7 (+14%) | 2 -> 2 |

- Stale check on anchored edits (measured): on shared, the stale deny fired 0 to 5 times per run on Edit calls, and agent calls rose with it (13 to 30). Plain agents doing the same edits never hit the host's stale error and passed. Now only a whole-file Write is refused; an Edit goes through with a notice. Shared cost went from +24% to +11%.
- What is left: per run, loom's subagents use about the same tokens as plain's (contract: cache writes 35.1k vs 34.4k). The gap is main: +8.8k cache-write and +44k cache-read tokens a run, the 64-role listing sent with each main call. agent.offer cannot keep a type out of the listing and still let it be spawned, so closing it means fewer or shorter role descriptions.

Against the acceptance rule (correctness equal or better, no more than 10% worse on turns, wall time or cost): shop passes. Shared is just over on cost (+11%) and wall (+14%). Contract fails on cost and wall time.

## Risks

- A peer that makes no tool call sees a notice late. Mitigated: urgent matters use loom_send or kind=question.
- Fewer replies means less visible agreement; objections still arrive as replies.
