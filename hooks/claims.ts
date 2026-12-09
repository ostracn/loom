import type { LoomClaimRow } from '../types/index'

export type Who = { id: string; role: string; instance: string }
export type Claim = LoomClaimRow

export type Acquire = { ok: true; isNew: boolean } | { ok: false; claim: Claim }

const key = (w: string, p: string) => w + '\0' + p

// Every method is synchronous on purpose: a check-and-set with no await inside never interleaves.
export class ClaimTable {
  private m = new Map<string, Claim>()

  acquire(worktree: string, path: string, who: Who, now: number): Acquire {
    const k = key(worktree, path)
    const c = this.m.get(k)
    if (c && c.holderId !== who.id) return { ok: false, claim: c }
    if (c) {
      c.lastWrite = now
      return { ok: true, isNew: false }
    }
    this.m.set(k, { worktree, path, holderId: who.id, role: who.role, instance: who.instance, since: now, lastWrite: now })
    return { ok: true, isNew: true }
  }

  touch(worktree: string, path: string, who: Who, now: number): void {
    const c = this.m.get(key(worktree, path))
    if (c && c.holderId === who.id) c.lastWrite = now
  }

  holder(worktree: string, path: string): Claim | undefined {
    return this.m.get(key(worktree, path))
  }

  release(worktree: string, path: string, who: Who): { ok: true } | { ok: false; reason: string } {
    const c = this.m.get(key(worktree, path))
    if (!c) return { ok: false, reason: `${path} has no claim to release` }
    if (c.holderId !== who.id) return { ok: false, reason: `${path} is claimed by ${c.instance}, not by you; only the holder can release it` }
    this.m.delete(key(worktree, path))
    return { ok: true }
  }

  releaseAll(agentId: string): Claim[] {
    const out: Claim[] = []
    for (const [k, c] of this.m) if (c.holderId === agentId) (this.m.delete(k), out.push(c))
    return out
  }

  expire(now: number, idleMs: number): Claim[] {
    const out: Claim[] = []
    for (const [k, c] of this.m) if (now - c.lastWrite > idleMs) (this.m.delete(k), out.push(c))
    return out
  }

  list(): Claim[] {
    return [...this.m.values()].map(c => ({ ...c }))
  }

  load(rows: readonly Claim[]): void {
    for (const c of rows) this.m.set(key(c.worktree, c.path), { ...c })
  }
}

export function denyText(c: Claim, now: number): string {
  const ago = Math.max(0, Math.round((now - c.lastWrite) / 1000))
  return `loom: ${c.path} is claimed by ${c.instance} (last write ${ago}s ago). Do not edit it; message the holder with loom_send, wait for the claim to be released or idle out, or work on another file.`
}
