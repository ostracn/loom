## Why

Measured live, loom inflates turns. Every hive post is sent to every live agent with a message that wakes idle teammates for a new turn, the post body invites a reply, and a rule forces a reply to a peer's plan before editing a file it names. Agents answer "Noted/Agreed", each acknowledgement wakes its author, and each teammate turn end wakes main again. In one run feature-builder took 5 turns, mostly acknowledgements, and main took 7. Coordination should cost fewer turns than it saves.

## What Changes

- Wake budget: only a direct message (loom_send) or a post of kind question wakes its recipients. Plan, idea, finding, decision and reply posts are stored in the hive and delivered as a loom notice on each live peer's next tool result. A reply to your own post is a notice to you, not a wake.
- No acknowledgement traffic: the rules say to reply only to object, correct or answer a question, never to agree or acknowledge. The post body carries the reply invitation only for questions.
- The reply-before-editing rule is removed; edit claims already prevent collisions.
- Main is notified only of decisions, questions and replies to its own posts, and is never woken by a post.
- Metrics add wakes (sends that woke a teammate) and turnsPerAgent (turns of non-main agents divided by their number), in the session record and the Metrics tab.
- A benchmark under bench/ measures the effect against plain subagents.
- loom_fork's teammate-refusal check becomes a tested pure helper.

Acceptance: the change is accepted only if loom beats or matches plain subagents on correctness and does not lose on turns, wall time or cost by more than 10%.

## Out of scope

- Host-drawn rows (host limits).
- New roles.
- Cross-session messaging changes.

## Impact

hooks/gate.ts (post), hooks/rules.ts, hooks/metrics.ts, hooks/telemetry.ts, hooks/pane.tsx, hooks/register.ts, README.md, tests, bench/. Specs: agent-messaging, hive-knowledge, session-metrics.
