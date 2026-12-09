import test from 'node:test'
import assert from 'node:assert/strict'
const inv = await import('../src/inventory.js')
const ord = await import('../src/orders.js')
const rep = await import('../src/report.js')
const fresh = () => { inv.reset(); ord.resetOrders() }

test('reserve returns remaining', () => { fresh(); inv.add('a', 5); assert.equal(inv.reserve('a', 2), 3); assert.equal(inv.get('a'), 3) })
test('reserve exact stock', () => { fresh(); inv.add('a', 2); assert.equal(inv.reserve('a', 2), 0) })
test('reserve short throws RangeError', () => {
  fresh(); inv.add('a', 1)
  assert.throws(() => inv.reserve('a', 2), (e) => e instanceof RangeError && e.message === 'insufficient stock')
  assert.equal(inv.get('a'), 1)
})
test('reserve unknown sku throws', () => { fresh(); assert.throws(() => inv.reserve('x', 1), RangeError) })
test('placeOrder returns id and lines', () => {
  fresh(); inv.add('a', 5); inv.add('b', 5)
  const lines = [{ sku: 'a', qty: 2 }, { sku: 'b', qty: 1 }]
  const o = ord.placeOrder(lines)
  assert.ok(Number.isInteger(o.id) && o.id > 0)
  assert.deepEqual(o.lines, lines)
  assert.equal(inv.get('a'), 3); assert.equal(inv.get('b'), 4)
})
test('ids increase', () => { fresh(); inv.add('a', 5); const a = ord.placeOrder([{ sku: 'a', qty: 1 }]); const b = ord.placeOrder([{ sku: 'a', qty: 1 }]); assert.ok(b.id > a.id) })
test('placeOrder is all or nothing', () => {
  fresh(); inv.add('a', 5); inv.add('b', 1)
  assert.throws(() => ord.placeOrder([{ sku: 'a', qty: 2 }, { sku: 'b', qty: 2 }]), (e) => e instanceof RangeError && e.message === 'insufficient stock')
  assert.equal(inv.get('a'), 5); assert.equal(inv.get('b'), 1)
})
test('failed order is not counted', () => {
  fresh(); inv.add('a', 1)
  assert.throws(() => ord.placeOrder([{ sku: 'a', qty: 2 }]))
  assert.equal(ord.orderCount(), 0); assert.equal(rep.summary().orders, 0)
})
test('duplicate sku lines add up', () => {
  fresh(); inv.add('a', 3)
  assert.throws(() => ord.placeOrder([{ sku: 'a', qty: 2 }, { sku: 'a', qty: 2 }]), RangeError)
  assert.equal(inv.get('a'), 3)
  ord.placeOrder([{ sku: 'a', qty: 1 }, { sku: 'a', qty: 2 }])
  assert.equal(inv.get('a'), 0)
})
test('empty order is valid', () => { fresh(); const o = ord.placeOrder([]); assert.deepEqual(o.lines, []); assert.equal(ord.orderCount(), 1) })
test('lowStock strictly below, sorted', () => {
  fresh(); inv.add('c', 1); inv.add('a', 2); inv.add('b', 5); inv.add('d', 3)
  assert.deepEqual(rep.lowStock(3), ['a', 'c'])
})
test('lowStock includes drained skus', () => { fresh(); inv.add('z', 1); inv.reserve('z', 1); assert.deepEqual(rep.lowStock(1), ['z']) })
test('lowStock empty', () => { fresh(); assert.deepEqual(rep.lowStock(10), []) })
test('summary counts successful orders', () => { fresh(); inv.add('a', 2); ord.placeOrder([{ sku: 'a', qty: 1 }]); assert.deepEqual(rep.summary(), { skus: 1, units: 1, orders: 1 }) })
