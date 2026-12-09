export type LoomEvent =
  | { type: 'claim'; worktree: string; path: string; agentId: string; instance: string }
  | { type: 'release'; worktree: string; path: string; agentId: string; instance: string; reason: string }
  | { type: 'deny'; kind: 'claim' | 'stale' | 'release' | 'check' | 'plan'; agentId: string; instance: string; path: string; reason: string }
  | { type: 'read'; agentId: string; worktree: string; path: string; version: number }
  | { type: 'write'; agentId: string; instance: string; worktree: string; path: string; version: number; ok: boolean }
  | { type: 'outside-change'; worktree: string; path: string; version: number }
  | { type: 'unversioned'; agentId: string; worktree: string; path: string; reason: string }
  | { type: 'tool'; agentId: string; tool: string; ms: number; isError: boolean; denied?: boolean }
  | { type: 'message'; kind: 'post' | 'direct'; fromId: string; from: string; delivered: string[]; toIds: string[]; failed: { to: string; reason: string }[] }
  | { type: 'post'; postId: string; kind: string; fromId: string; role: string; re?: string; files: number; replyMs?: number }
  | { type: 'error'; where: string; message: string }

type Handler = (e: LoomEvent) => void

// Seam for metrics, the error log and the pane: subscribe, never block. A throwing listener is ignored.
export class Bus {
  private hs = new Set<Handler>()
  on(h: Handler): () => void {
    this.hs.add(h)
    return () => this.hs.delete(h)
  }
  emit(e: LoomEvent): void {
    for (const h of [...this.hs]) {
      try {
        h(e)
      } catch {}
    }
  }
}
