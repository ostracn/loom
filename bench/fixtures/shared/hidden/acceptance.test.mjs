import test from 'node:test'
import assert from 'node:assert/strict'
const cart = await import('../src/cart.js')
const { checkout } = cart
const items = [{ sku: 'a', qty: 2, price: 10 }, { sku: 'b', qty: 1, price: 5.5 }]

test('exports are functions', () => {
  for (const n of ['lineTotal', 'applyDiscount', 'applyTax', 'checkout']) assert.equal(typeof cart[n], 'function', n)
})
test('lineTotal unchanged', () => { assert.equal(cart.lineTotal({ sku: 'x', qty: 3, price: 2.5 }), 7.5) })
test('no code, no region', () => { assert.deepEqual(checkout(items, {}), { subtotal: 25.5, discount: 0, tax: 0, total: 25.5 }) })
test('empty cart', () => { assert.deepEqual(checkout([], { code: 'SAVE10', region: 'CA' }), { subtotal: 0, discount: 0, tax: 0, total: 0 }) })
test('SAVE10', () => { assert.deepEqual(checkout(items, { code: 'SAVE10' }), { subtotal: 25.5, discount: 2.55, tax: 0, total: 22.95 }) })
test('FLAT5', () => { assert.deepEqual(checkout(items, { code: 'FLAT5' }), { subtotal: 25.5, discount: 5, tax: 0, total: 20.5 }) })
test('FLAT5 never below 0', () => { assert.deepEqual(checkout([{ sku: 'a', qty: 1, price: 3 }], { code: 'FLAT5' }), { subtotal: 3, discount: 3, tax: 0, total: 0 }) })
test('unknown code', () => { assert.equal(checkout(items, { code: 'BOGUS' }).discount, 0) })
test('CA tax', () => { assert.deepEqual(checkout(items, { region: 'CA' }), { subtotal: 25.5, discount: 0, tax: 1.85, total: 27.35 }) })
test('NY tax', () => { assert.deepEqual(checkout(items, { region: 'NY' }), { subtotal: 25.5, discount: 0, tax: 1.02, total: 26.52 }) })
test('other region no tax', () => { assert.equal(checkout(items, { region: 'TX' }).tax, 0) })
test('tax applies after discount', () => { assert.deepEqual(checkout(items, { code: 'SAVE10', region: 'NY' }), { subtotal: 25.5, discount: 2.55, tax: 0.92, total: 23.87 }) })
test('FLAT5 with CA tax', () => { assert.deepEqual(checkout([{ sku: 'a', qty: 4, price: 25 }], { code: 'FLAT5', region: 'CA' }), { subtotal: 100, discount: 5, tax: 6.89, total: 101.89 }) })
test('rounding to cents', () => { assert.deepEqual(checkout([{ sku: 'a', qty: 3, price: 3.33 }], { code: 'SAVE10', region: 'CA' }), { subtotal: 9.99, discount: 1, tax: 0.65, total: 9.64 }) })
