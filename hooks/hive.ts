export const KINDS = ['plan', 'idea', 'finding', 'question', 'reply', 'decision'] as const
export type Kind = (typeof KINDS)[number]
export type Post = { id: string; at: number; from: string; role: string; kind: Kind; text: string; re?: string; files?: string[] }
export type HiveQuery = { query?: string; file?: string; limit?: number }

export const HIVE_CAP = 500
export const DIGEST_MARK = '<!-- loom-hive -->'
const DIGEST_MAX = 1500
const LINE_MAX = 240
const MAX_READ_LIMIT = 50

const isKind = (k: unknown): k is Kind => (KINDS as readonly string[]).includes(k as string)
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

const sameFile = (a: string, b: string) => {
  const x = a.replace(/\\/g, '/').replace(/^\.\//, '')
  const y = b.replace(/\\/g, '/').replace(/^\.\//, '')
  return x === y || x.endsWith('/' + y) || y.endsWith('/' + x)
}

export const formatPost = (p: Post, max = Infinity) =>
  `#${p.id} ${p.kind} from ${p.from}${p.re !== undefined ? ` (re #${p.re})` : ''}${p.files?.length ? ` [${p.files.join(', ')}]` : ''}: ${clip(p.text.replace(/\s+/g, ' '), max)}`

const parse = (text: string | null): Post[] => {
  const out: Post[] = []
  for (const line of (text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const p = JSON.parse(line)
      const id = typeof p?.id === 'number' || (typeof p?.id === 'string' && p.id) ? String(p.id) : ''
      if (id && isKind(p.kind) && typeof p.text === 'string' && typeof p.from === 'string') out.push({ ...p, id, ...(p.re !== undefined && p.re !== null ? { re: String(p.re) } : {}) })
    } catch {}
  }
  return out
}

// The repository's shared knowledge. Each session writes only its own file (.loom/hive/<session>.jsonl) and reads the union of all of them,
// so concurrent sessions never overwrite each other. Post ids are "<first 4 chars of the session id>-<n>".
export class Hive {
  // The newest HIVE_CAP posts of every source, oldest first.
  posts: Post[] = []
  // Per session, never persisted: who wrote each post, who has posted a plan, which posts already drew a reply.
  readonly authors = new Map<string, string>()
  readonly planned = new Set<string>()
  readonly replied = new Set<string>()
  private mine: Post[] = []
  private others: Post[] = []
  private prefix = 'anon'
  private nextSeq = 1

  setSession(sessionId: string): void {
    this.prefix = sessionId.replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase() || 'anon'
  }

  // own: this session's file; others: every other source's text (peer sessions' files, the legacy single file).
  load(own: string | null, others: (string | null)[] = []): void {
    if (this.mine.length) return
    this.mine = parse(own).slice(-HIVE_CAP)
    const seq = (p: Post) => (p.id.startsWith(this.prefix + '-') ? Number(p.id.slice(this.prefix.length + 1)) || 0 : 0)
    this.nextSeq = this.mine.reduce((m, p) => Math.max(m, seq(p)), 0) + 1
    this.refresh(others)
  }

  refresh(others: (string | null)[]): void {
    this.others = others.flatMap(parse)
    this.merge()
  }

  private merge(): void {
    const seen = new Set<string>()
    const all = [...this.mine, ...this.others].filter(p => !seen.has(p.id) && !!seen.add(p.id))
    this.posts = all.sort((a, b) => a.at - b.at).slice(-HIVE_CAP)
  }

  add(p: Omit<Post, 'id'>): Post {
    const full: Post = { ...p, id: `${this.prefix}-${this.nextSeq++}` }
    this.mine.push(full)
    if (this.mine.length > HIVE_CAP) this.mine.splice(0, this.mine.length - HIVE_CAP)
    this.merge()
    return full
  }

  get(id: string): Post | undefined {
    const k = String(id).trim().replace(/^#/, '')
    return this.posts.find(p => p.id === k)
  }

  // This session's own posts: the content of its file.
  serialize(): string {
    return this.mine.map(p => JSON.stringify(p)).join('\n') + '\n'
  }

  // The newest `limit` entries matching the text (in text, author, role or kind) and the file (named in files or in the text), oldest first.
  query(q: HiveQuery = {}): Post[] {
    const text = q.query?.trim().toLowerCase()
    const file = q.file?.trim()
    const limit = Math.min(Math.max(Math.floor(Number(q.limit) || 10), 1), MAX_READ_LIMIT)
    const hit = this.posts.filter(
      p =>
        (!text || `${p.text} ${p.from} ${p.role} ${p.kind}`.toLowerCase().includes(text)) &&
        (!file || p.files?.some(f => sameFile(f, file)) || p.text.includes(file)),
    )
    return hit.slice(-limit)
  }

  // Decisions first (newest first), then the newest other entries; stays within about 1500 characters.
  digest(): string {
    const head = `${DIGEST_MARK}\nLoom hive (shared knowledge of this repository; follow its decisions):`
    if (!this.posts.length) return head + '\n(empty: you are first; post your plan)'
    const rev = [...this.posts].reverse()
    const order = [...rev.filter(p => p.kind === 'decision'), ...rev.filter(p => p.kind !== 'decision')]
    const lines: string[] = []
    let size = head.length
    for (const p of order) {
      const l = formatPost(p, LINE_MAX)
      if (size + l.length + 1 > DIGEST_MAX) break
      lines.push(l)
      size += l.length + 1
    }
    return [head, ...lines].join('\n')
  }
}
