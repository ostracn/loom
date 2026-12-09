import test from 'node:test'
import assert from 'node:assert/strict'
import { lineTotal } from '../src/cart.js'

test('lineTotal', () => {
  assert.equal(lineTotal({ sku: 'a', qty: 3, price: 5 }), 15)
})
