## Context

`gate.post` sent each post through `message()`, which calls the host's session send for every live agent. A send to a teammate starts a turn for it. Notices (`NoticeQueue`) instead ride on a recipient's next tool result and cost no turn.

## Decisions

- Questions and direct messages keep the send path: the sender wants an answer now. Everything else uses `NoticeQueue.queueText` for each live peer in any worktree, as the broadcast did. The Mailbox record is still written so the pane feed and loom_inbox show every post. Alternative considered: a batch digest per tool call; rejected, the notice queue already batches per recipient.
- Main is not a notice recipient of ordinary posts (unchanged): decisions, questions and replies to its own posts only. It is marked as a Mailbox recipient for display.
- A wake is a successful send to a non-main agent, counted on the sender from the existing message event. Notices are not wakes.
- The reply-before-editing rule goes. Claims deny a second writer and versions deny stale edits, so the rule bought nothing but replies.
- `isTeammateRefusal(reason)` is exported from hooks/register.ts so the thrown and returned-deny refusal paths are testable without the host.

- Auto-plan: when a loom agent is spawned (agent.spawn hook, loom_fork), loom posts its plan: kind plan, text the spawn description plus the first 240 characters of the task before the rules block, files the paths the task names (at most 10). It is a notice like any post, wakes nobody, and marks the agent planned. Measured: a self-posted plan cost every agent a whole model call before its first tool. The plan gate stays only as a fallback for a loom agent with no plan (the auto-post failed). A resumed agent is not planned again. Rules are shortened: every line costs tokens in every agent.

## Risks

- A peer that makes no tool call sees a notice late. Mitigated: urgent matters use loom_send or kind=question.
- Fewer replies means less visible agreement; objections still arrive as replies.
