import { lineDiff } from './diff'
import type { LoomVersionRow } from '../types/index'

const HISTORY = 6
const MAX_TEXT = 256 * 1024

// shortcut: 53-bit FNV-style string hash, not cryptographic; swap for SHA-256 if tamper-resistance matters.
export function hashText(s: string | null): string {
  if (s === null) return 'absent'
  let a = 0x811c9dc5
  let b = 0x1b873593
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b + c, 0x85ebca6b) ^ (b >>> 13)
  }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16) + ':' + s.length
}

type Entry = { version: number; hash: string; lastWriter: string; text: string | null; history: Map<number, string | null> }

export const vkey = (w: string, p: string) => w + '\0' + p

export type Stale = { seen: number; current: number; lastWriter: string; diff: string }

export class VersionTable {
  private e = new Map<string, Entry>()
  private seen = new Map<string, Map<string, number>>()

  private snap(en: Entry) {
    en.history.set(en.version, en.text)
    for (const v of [...en.history.keys()]) if (v <= en.version - HISTORY) en.history.delete(v)
  }

  // Compares disk with the last recorded hash; a mismatch is a new version written by "outside".
  observe(k: string, text: string | null): { entry: Entry; isOutside: boolean } {
    const hash = hashText(text)
    const stored = text !== null && text.length > MAX_TEXT ? null : text
    let en = this.e.get(k)
    if (!en) {
      en = { version: text === null ? 0 : 1, hash, lastWriter: 'outside', text: stored, history: new Map() }
      this.snap(en)
      this.e.set(k, en)
      return { entry: en, isOutside: false }
    }
    if (hash === en.hash) return { entry: en, isOutside: false }
    en.version += 1
    en.hash = hash
    en.text = stored
    en.lastWriter = 'outside'
    this.snap(en)
    return { entry: en, isOutside: true }
  }

  private mark(agentId: string, k: string, v: number) {
    let m = this.seen.get(agentId)
    if (!m) this.seen.set(agentId, (m = new Map()))
    m.set(k, v)
  }

  recordRead(agentId: string, k: string, text: string | null): number {
    const { entry } = this.observe(k, text)
    this.mark(agentId, k, entry.version)
    return entry.version
  }

  has(k: string): boolean {
    return this.e.has(k)
  }

  markSeen(agentId: string, k: string): number {
    const v = this.version(k)
    this.mark(agentId, k, v)
    return v
  }

  lastSeen(agentId: string, k: string): number | undefined {
    return this.seen.get(agentId)?.get(k)
  }

  version(k: string): number {
    return this.e.get(k)?.version ?? 0
  }

  checkStale(agentId: string, k: string): Stale | undefined {
    const en = this.e.get(k)
    const s = this.lastSeen(agentId, k)
    if (!en || s === undefined || s >= en.version) return undefined
    return { seen: s, current: en.version, lastWriter: en.lastWriter, diff: this.diffSince(k, s) }
  }

  recordWrite(agentId: string, writer: string, k: string, text: string | null): number {
    let en = this.e.get(k)
    if (!en) this.e.set(k, (en = { version: 0, hash: 'absent', lastWriter: 'outside', text: null, history: new Map() }))
    const hash = hashText(text)
    if (hash !== en.hash) {
      en.version += 1
      en.hash = hash
      en.text = text !== null && text.length > MAX_TEXT ? null : text
      en.lastWriter = writer
      this.snap(en)
    } else en.lastWriter = writer
    this.mark(agentId, k, en.version)
    return en.version
  }

  diffSince(k: string, from: number): string {
    const en = this.e.get(k)
    if (!en) return '(no record)'
    if (!en.history.has(from) || (en.text === null && en.hash !== 'absent')) return '(diff not kept; re-read the file)'
    return lineDiff(en.history.get(from) ?? '', en.text ?? '')
  }

  rows(): LoomVersionRow[] {
    return [...this.e].map(([k, v]) => {
      const [worktree, path] = k.split('\0')
      return { worktree: worktree!, path: path!, version: v.version, hash: v.hash, lastWriter: v.lastWriter }
    })
  }

  load(rows: readonly LoomVersionRow[]): void {
    for (const r of rows) {
      const k = vkey(r.worktree, r.path)
      if (!this.e.has(k)) this.e.set(k, { version: r.version, hash: r.hash, lastWriter: r.lastWriter, text: null, history: new Map() })
    }
  }
}
