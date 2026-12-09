export type LoomClaimRow = {
  worktree: string
  path: string
  holderId: string
  role: string
  instance: string
  since: number
  lastWrite: number
}

export type LoomVersionRow = {
  worktree: string
  path: string
  version: number
  hash: string
  lastWriter: string
}

declare module 'claude-code' {
  interface PluginState {
    loom: { claims: LoomClaimRow[]; versions: LoomVersionRow[]; tab: string; tick: number }
  }
}
