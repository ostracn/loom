import test from 'node:test'
import assert from 'node:assert/strict'
import { reset, add } from '../src/inventory.js'
import { summary } from '../src/report.js'

test('summary counts units', () => {
  reset()
  add('a', 2)
  add('b', 3)
  assert.deepEqual(summary(), { skus: 2, units: 5, orders: 0 })
})
