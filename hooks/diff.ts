// Line diff for notices and stale denials. Trims common head and tail, then LCS on the middle.
const MAX_MID = 400

export function lineDiff(a: string, b: string, maxChars = 1500): string {
  const x = a.split('\n')
  const y = b.split('\n')
  let s = 0
  while (s < x.length && s < y.length && x[s] === y[s]) s++
  let e = 0
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++
  const mx = x.slice(s, x.length - e)
  const my = y.slice(s, y.length - e)
  const out: string[] = [`@@ line ${s + 1} @@`]
  if (mx.length > MAX_MID || my.length > MAX_MID) {
    out.push(`(${mx.length} lines replaced by ${my.length} lines; too large to show)`)
  } else {
    const n = mx.length
    const m = my.length
    const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        t[i]![j] = mx[i] === my[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!)
    let i = 0
    let j = 0
    while (i < n || j < m) {
      if (i < n && j < m && mx[i] === my[j]) {
        i++
        j++
      } else if (j < m && (i >= n || t[i]![j + 1]! >= t[i + 1]![j]!)) out.push('+' + my[j++])
      else out.push('-' + mx[i++])
    }
  }
  const text = out.join('\n')
  return text.length > maxChars ? text.slice(0, maxChars) + '\n... diff cut; re-read the file' : text
}
