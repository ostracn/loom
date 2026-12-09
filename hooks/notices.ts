import type { VersionTable } from './versions'

type Change = { path: string; key: string; from: number; writers: Set<string> }

// Worktree notices: queued per recipient, batched per file, delivered on the recipient's next tool result.
export class NoticeQueue {
  private changes = new Map<string, Map<string, Change>>()
  private texts = new Map<string, string[]>()

  queueChange(recipients: readonly string[], key: string, path: string, fromVersion: number, writer: string): void {
    for (const r of recipients) {
      let m = this.changes.get(r)
      if (!m) this.changes.set(r, (m = new Map()))
      const c = m.get(key)
      if (c) c.writers.add(writer)
      else m.set(key, { path, key, from: fromVersion, writers: new Set([writer]) })
    }
  }

  queueText(recipients: readonly string[], text: string): void {
    for (const r of recipients) this.texts.set(r, [...(this.texts.get(r) ?? []), text])
  }

  pending(agentId: string): boolean {
    return (this.texts.get(agentId)?.length ?? 0) > 0 || (this.changes.get(agentId)?.size ?? 0) > 0
  }

  flush(agentId: string, versions: VersionTable): string[] {
    const out = this.texts.get(agentId) ?? []
    this.texts.delete(agentId)
    const m = this.changes.get(agentId)
    this.changes.delete(agentId)
    for (const c of m?.values() ?? [])
      out.push(`loom notice: ${c.path} is now v${versions.version(c.key)}, changed by ${[...c.writers].join(', ')}:\n${versions.diffSince(c.key, c.from)}`)
    return out
  }
}
