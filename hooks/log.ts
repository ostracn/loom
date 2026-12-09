export type LogDeps = {
  // folder and session id are unknown until session.start; nothing is written before both are
  target(): { dir: string; sessionId: string } | undefined
  write(path: string, text: string): Promise<void>
  now(): number
  onFail(err: unknown): void
  maxBytes?: number
  minMs?: number
}

export const MAX_PART_BYTES = 1024 * 1024

export function utf8Len(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c < 0xdc00) (n += 4, i++)
    else n += 3
  }
  return n
}

// $.fs has no append: one serial chain rewrites the current part file from memory, at most once a second.
// A part is closed at maxBytes and the next one started, so a rewrite stays small. Never throws, never blocks the caller.
export class LogWriter {
  private part = 0
  private lines: string[] = []
  private bytes = 0
  private dirty = false
  private last = -Infinity
  private chain: Promise<void> = Promise.resolve()
  private closed = new Map<number, string>()
  private unwritten = new Set<number>()

  constructor(private d: LogDeps) {}

  push(rec: Record<string, unknown>): void {
    try {
      const line = JSON.stringify(rec) + '\n'
      const len = utf8Len(line)
      if (this.lines.length && this.bytes + len > (this.d.maxBytes ?? MAX_PART_BYTES)) this.closePart()
      this.lines.push(line)
      this.bytes += len
      this.dirty = true
      void this.flush(false)
    } catch (err) {
      this.fail(err)
    }
  }

  private closePart(): void {
    const p = this.part++
    const text = this.lines.join('')
    this.closed.set(p, text)
    this.lines = []
    this.bytes = 0
    this.dirty = false
    this.enqueue(text, p)
  }

  private enqueue(text: string, part: number): void {
    const t = this.d.target()
    if (!t) return void (part < this.part && this.unwritten.add(part))
    const path = `${t.dir}/${t.sessionId}.${part}.jsonl`
    this.chain = this.chain.then(() => this.d.write(path, text)).then(() => void this.closed.delete(part), err => {
      if (part === this.part) this.dirty = true
      else this.unwritten.add(part)
      this.fail(err)
    })
  }

  flush(force: boolean): Promise<void> {
    try {
      const now = this.d.now()
      if ((this.dirty || this.unwritten.size) && this.d.target() && (force || now - this.last >= (this.d.minMs ?? 1000))) {
        this.last = now
        for (const p of [...this.unwritten]) {
          this.unwritten.delete(p)
          this.enqueue(this.closed.get(p) ?? '', p)
        }
        if (!this.dirty) return this.chain
        this.dirty = false
        this.enqueue(this.lines.join(''), this.part)
      }
    } catch (err) {
      this.fail(err)
    }
    return this.chain
  }

  private fail(err: unknown): void {
    try {
      this.d.onFail(err)
    } catch {}
  }

  get currentPart(): number {
    return this.part
  }
}
