import test from 'node:test'
import assert from 'node:assert/strict'
const idx = await import('../src/index.js')
const { registry, run } = idx

test('registry lists all three plugins', () => { assert.deepEqual(Object.keys(registry).sort(), ['count', 'reverse', 'upper']) })
test('upper', () => { assert.equal(run('upper', 'abC d'), 'ABC D') })
test('reverse', () => { assert.equal(run('reverse', 'abc'), 'cba') })
test('count', () => { assert.equal(run('count', ' a  b\tc\n'), 3) })
test('count empty', () => { assert.equal(run('count', ''), 0) })
test('unknown plugin throws', () => { assert.throws(() => run('nope', 'x')) })
test('plugin files exist and are functions', async () => {
  for (const n of ['upper', 'reverse', 'count']) assert.equal(typeof (await import('../src/plugins/' + n + '.js')).default, 'function', n)
})
test('registry entries are the plugin functions', async () => {
  for (const n of ['upper', 'reverse', 'count']) assert.equal(registry[n], (await import('../src/plugins/' + n + '.js')).default, n)
})
