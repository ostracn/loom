export const KINDS = ['plan', 'idea', 'finding', 'question', 'reply', 'decision'] as const
export type Kind = (typeof KINDS)[number]
export type Post = { id: number; at: number; from: string; role: string; kind: Kind; text: string; re?: number; files?: string[] }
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

// The repository's shared knowledge. shortcut: whole-file rewrite on each post and last writer wins across concurrent sessions, upgrade to segmented files if it grows.
export class Hive {
  posts: Post[] = []
  // Per session, never persisted: who wrote each post, who has posted a plan, which posts already drew a reply.
  readonly authors = new Map<number, string>()
  readonly planned = new Set<string>()
  readonly replied = new Set<number>()
  private nextId = 1

  load(text: string | null): void {
    if (this.posts.length) return
    const out: Post[] = []
    for (const line of (text ?? '').split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const p = JSON.parse(line)
        if (Number.isInteger(p?.id) && isKind(p.kind) && typeof p.text === 'string' && typeof p.from === 'string') out.push(p)
      } catch {}
    }
    this.posts = out.slice(-HIVE_CAP)
    this.nextId = this.posts.reduce((m, p) => Math.max(m, p.id), 0) + 1
  }

  add(p: Omit<Post, 'id'>): Post {
    const full: Post = { ...p, id: this.nextId++ }
    this.posts.push(full)
    if (this.posts.length > HIVE_CAP) this.posts.splice(0, this.posts.length - HIVE_CAP)
    return full
  }

  get(id: number): Post | undefined {
    return this.posts.find(p => p.id === id)
  }

  serialize(): string {
    return this.posts.map(p => JSON.stringify(p)).join('\n') + '\n'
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
