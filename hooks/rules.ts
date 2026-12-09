import { DIGEST_MARK } from './hive'

export const RULES_MARK = '<!-- loom-rules -->'

export const RULES = `${RULES_MARK}
Loom rules (several agents share this session; follow them):
- Read the hive digest below before any tool and follow its decisions. loom_hive reads more (query, file).
- Before your first non-loom tool, post your plan: loom_post kind=plan text=... files=[...]. Other tools are refused until you do.
- Posts reach peers as notices on their next tool call. To make a peer act now, use loom_send or kind=question. Reply only to object, correct or answer a question; never to agree or acknowledge.
- Post findings and decisions as you learn them (kind finding or decision), blockers as kind question. Keep posts short.
- Fork research or side work that would take more than a few tool calls: loom_fork task=... role=... (role optional).
- Your first edit to a file claims it. Release it with loom_release when you are done with that file.
- A denial names the holder. Message them with loom_send, or pick other work; never edit around it.
- A "changed since you read it" denial means: read the file again, then redo the edit on the new text.
- A "loom notice" in a tool result is a fact about a peer's change; re-read before you build on that file.
- When told you have messages, read them with loom_inbox before going on.
- Reply with results only: no claim, notice or message text in your final answer.`

export const isLoomRole = (subagentType: string | undefined) => typeof subagentType === 'string' && subagentType.startsWith('loom:')

// Appends the rules block and the hive digest to a loom role's task prompt, once.
export function withRules(prompt: string, subagentType: string | undefined, digest?: string): string {
  if (!isLoomRole(subagentType) || prompt.includes(RULES_MARK)) return prompt
  return prompt.replace(/\s*$/, '') + '\n\n' + RULES + (digest ? '\n\n' + digest : '')
}

// A fork of a loom agent already holds the rules in its copied context: it gets the current digest only.
export function withDigest(prompt: string, digest: string): string {
  return prompt.includes(DIGEST_MARK) ? prompt : prompt.replace(/\s*$/, '') + '\n\n' + digest
}
