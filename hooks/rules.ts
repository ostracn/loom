import { DIGEST_MARK } from './hive'

export const RULES_MARK = '<!-- loom-rules -->'

export const RULES = `${RULES_MARK}
Loom rules (shared session):
- Read the hive digest below first and follow its decisions. loom_hive reads more.
- Your task is already posted to the hive as your plan. Post again only to change it (loom_post kind=plan), to share a finding or decision that peers need, or to ask (kind=question).
- Posts reach peers as notices on their next tool call. To make a peer act now, use loom_send or kind=question. Reply only to object, correct or answer a question; never to agree or acknowledge.
- Fork side work of more than a few tool calls: loom_fork task=... role=...
- Claims are advisory: your first edit to a file records you as its editor; loom_release clears the record. If a notice says a peer is also editing your file, re-read it before your next edit; do not message them unless your changes conflict.
- "Changed since you read it" on a Write: read the file again, then redo the write.
- A "loom notice" is a fact about a peer's change; re-read before building on that file. When told you have messages, read them with loom_inbox.
- Final answer: results only, no claim, notice or message text.`

// The plan loom posts for a spawned agent: description plus the head of its task (before the rules and digest), and the paths the task names.
export function planFrom(description: string | undefined, prompt: string): { text: string; files: string[] } {
  const task = prompt.split(RULES_MARK)[0]!.split(DIGEST_MARK)[0]!.replace(/\s+/g, ' ').trim()
  const head = task.length > 240 ? task.slice(0, 240) + '...' : task
  const files = new Set<string>()
  for (const m of task.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ').matchAll(/[\w.@~-]+(?:\/[\w.@~-]+)+|[\w-]+\.[A-Za-z][A-Za-z0-9]{1,4}\b/g)) {
    const f = m[0].replace(/^\.\//, '').replace(/\.+$/, '')
    if (f && !/^\d+(\.\d+)*$/.test(f)) files.add(f)
  }
  return { text: [description?.trim(), head].filter(Boolean).join(': ') || 'task', files: [...files].slice(0, 10) }
}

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
