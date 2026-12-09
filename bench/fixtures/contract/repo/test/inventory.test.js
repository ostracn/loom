import test from 'node:test'
import assert from 'node:assert/strict'
import { reset, add, remove, get } from '../src/inventory.js'

test('add and remove', () => {
  reset()
  assert.equal(add('a', 5), 5)
  assert.equal(remove('a', 2), 3)
  assert.throws(() => remove('a', 9), RangeError)
  assert.equal(get('zzz'), 0)
})
