export function norm(p: string): string {
  const s = p.replace(/\\/g, '/')
  const drive = /^[A-Za-z]:/.test(s)
  const abs = s.startsWith('/') || drive
  const out: string[] = []
  for (const seg of s.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (out.length && out[out.length - 1] !== '..' && !/^[A-Za-z]:$/.test(out[out.length - 1]!)) out.pop()
      else if (!abs) out.push('..')
      continue
    }
    out.push(seg)
  }
  let r = out.join('/')
  if (s.startsWith('/') && !drive) r = '/' + r
  // shortcut: drive-letter paths are lowercased (Windows is case-insensitive), POSIX paths keep case
  return drive ? r.toLowerCase() : r
}

export const isAbs = (p: string) => p.startsWith('/') || p.startsWith('\\') || /^[A-Za-z]:/.test(p)

export const resolvePath = (cwd: string, p: string) => norm(isAbs(p) ? p : cwd + '/' + p)

export const relTo = (root: string, p: string) => (p.startsWith(root + '/') ? p.slice(root.length + 1) : p)
