import { isAbs, norm } from './paths'

// Worktree root = nearest ancestor of cwd holding a .git entry (file or folder); cwd itself outside git. Cached per cwd.
export class RootFinder {
  private cache = new Map<string, string>()
  constructor(private exists: (path: string) => Promise<boolean>) {}

  async root(cwd: string): Promise<string> {
    const start = norm(cwd)
    const hit = this.cache.get(start)
    if (hit !== undefined) return hit
    let found = start
    let dir = start
    for (let i = 0; i < 64; i++) {
      let has = false
      try {
        has = await this.exists(dir + '/.git')
      } catch {}
      if (has) {
        found = dir
        break
      }
      if (dir === '' || !dir.includes('/')) break
      dir = dir.slice(0, dir.lastIndexOf('/'))
    }
    this.cache.set(start, found)
    return found
  }
}

// A linked worktree's .git file points into <main>/.git/worktrees/<name>: the main worktree is the parent of that common dir.
// Anything else (a .git folder, a separate git dir, no repo) is its own root.
export async function mainWorktree(root: string, read: (path: string) => Promise<string | null>): Promise<string> {
  let t: string | null = null
  try {
    t = await read(root + '/.git')
  } catch {}
  const m = t ? /^gitdir:\s*(.+?)\s*$/m.exec(t) : null
  if (!m) return root
  const dir = norm(isAbs(m[1]!) ? m[1]! : root + '/' + m[1])
  return /^(.*)\/\.git\/worktrees\/[^/]+$/.exec(dir)?.[1] ?? root
}
