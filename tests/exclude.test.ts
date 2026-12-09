import { expect, test } from 'claude-code/testing'
import { ensureExclude, excludePath, type GitIo } from '../hooks/exclude'

const io = (files: Record<string, string>, dirs: string[]): GitIo & { writes: string[] } => {
  const writes: string[] = []
  return {
    writes,
    read: async p => files[p] ?? null,
    isDir: async p => dirs.includes(p),
    write: async (p, t) => {
      files[p] = t
      writes.push(p)
    },
  }
}

test('writes .loom/ to the exclude file once', async () => {
  const i = io({ '/r/.git/info/exclude': '# x\n' }, ['/r/.git'])
  expect(await ensureExclude(i, '/r')).toBe(true)
  expect(await ensureExclude(i, '/r')).toBe(false)
  expect(i.writes.length).toBe(1)
  expect(await i.read('/r/.git/info/exclude')).toBe('# x\n.loom/\n')
})

test('creates the file, adds a missing newline, accepts the bare form', async () => {
  const a = io({}, ['/r/.git'])
  await ensureExclude(a, '/r')
  expect(await a.read('/r/.git/info/exclude')).toBe('.loom/\n')
  const b = io({ '/r/.git/info/exclude': 'x' }, ['/r/.git'])
  await ensureExclude(b, '/r')
  expect(await b.read('/r/.git/info/exclude')).toBe('x\n.loom/\n')
  const c = io({ '/r/.git/info/exclude': '.loom\n' }, ['/r/.git'])
  expect(await ensureExclude(c, '/r')).toBe(false)
})

test('finds the repository from a subfolder and from a linked worktree', async () => {
  const sub = io({}, ['/r/.git'])
  expect(await excludePath(sub, '/r/src/deep')).toBe('/r/.git/info/exclude')
  const wt = io({ '/w/.git': 'gitdir: /r/.git/worktrees/w\n', '/r/.git/worktrees/w/commondir': '../..\n' }, [])
  expect(await excludePath(wt, '/w')).toBe('/r/.git/info/exclude')
})

test('no repository, no write', async () => {
  const i = io({}, [])
  expect(await ensureExclude(i, '/nowhere')).toBe(false)
  expect(i.writes).toEqual([])
})
