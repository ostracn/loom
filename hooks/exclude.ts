import { norm } from './paths'

export type GitIo = {
  read(path: string): Promise<string | null>
  write(path: string, text: string): Promise<void>
  isDir(path: string): Promise<boolean>
}

const join = (...p: string[]) => p.join('/').replace(/\/+/g, '/')
const parent = (p: string) => p.replace(/\/[^/]*$/, '')

// Finds info/exclude of the repository holding cwd; a linked worktree's .git is a file naming its git dir.
export async function excludePath(io: GitIo, cwd: string): Promise<string | undefined> {
  let dir = cwd.replace(/\\/g, '/').replace(/\/$/, '')
  for (let i = 0; i < 40 && dir; i++) {
    const dotgit = join(dir, '.git')
    if (await io.isDir(dotgit)) return join(dotgit, 'info/exclude')
    const f = await io.read(dotgit)
    if (f !== null) {
      const m = /^gitdir:\s*(.+)$/m.exec(f)
      if (!m) return undefined
      const g = m[1]!.trim().replace(/\\/g, '/')
      const gitdir = /^([A-Za-z]:)?\//.test(g) ? g : join(dir, g)
      const common = (await io.read(join(gitdir, 'commondir')))?.trim()
      const root = common ? (/^([A-Za-z]:)?\//.test(common) ? common : join(gitdir, common)) : gitdir
      return norm(join(root, 'info/exclude'))
    }
    dir = parent(dir)
  }
  return undefined
}

// Adds entry to the exclude file once. Returns true only when it wrote.
export async function ensureExclude(io: GitIo, cwd: string, entry = '.loom/'): Promise<boolean> {
  const p = await excludePath(io, cwd)
  if (!p) return false
  const cur = (await io.read(p)) ?? ''
  const bare = entry.replace(/\/$/, '')
  if (cur.split(/\r?\n/).some(l => l.trim() === entry || l.trim() === bare)) return false
  await io.write(p, cur + (cur === '' || cur.endsWith('\n') ? '' : '\n') + entry + '\n')
  return true
}
