export const RULES_MARK = '<!-- loom-rules -->'

export const RULES = `${RULES_MARK}
Loom rules (several agents share this session; follow them):
- Your first edit to a file claims it. Release it with loom_release when you are done with that file.
- A denial names the holder. Message them with loom_send, or pick other work; never edit around it.
- A "changed since you read it" denial means: read the file again, then redo the edit on the new text.
- A "loom notice" in a tool result is a fact about a peer's change; re-read before you build on that file.
- Announce findings others need with loom_announce (a broken API, a changed contract, a blocker). Keep it short.
- When told you have messages, read them with loom_inbox before going on.
- Reply with results only: no claim, notice or message text in your final answer.`

export const isLoomRole = (subagentType: string | undefined) => typeof subagentType === 'string' && subagentType.startsWith('loom:')

// Appends the rules block to a loom role's task prompt, once.
export function withRules(prompt: string, subagentType: string | undefined): string {
  if (!isLoomRole(subagentType) || prompt.includes(RULES_MARK)) return prompt
  return prompt.replace(/\s*$/, '') + '\n\n' + RULES
}
