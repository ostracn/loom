import { norm } from './paths'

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
