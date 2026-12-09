import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
const inv = await import('../src/inventory.js')
const { placeOrder } = await import('../src/orders.js')
const { dailyReport, resetReport } = await import('../src/report.js')
beforeEach(() => { inv.reset(); resetReport() })
const order = (sku, qty, price) => placeOrder({ sku, qty, price })

test('report starts empty', () => { assert.deepEqual(dailyReport(), { placed: 0, rejected: 0, revenue: 0, topSku: null }) })
test('one placed order', () => {
  inv.add('a', 5)
  const r = order('a', 2, 10)
  assert.equal(r.ok, true)
  assert.deepEqual(dailyReport(), { placed: 1, rejected: 0, revenue: 20, topSku: 'a' })
  assert.equal(inv.get('a'), 3)
})
test('ids are positive and increasing', () => {
  inv.add('a', 5)
  const a = order('a', 1, 1), b = order('a', 1, 1)
  assert.ok(Number.isInteger(a.id) && a.id > 0 && b.id > a.id)
})
test('rejected order returns reason, never throws', () => {
  inv.add('a', 1)
  assert.deepEqual(order('a', 2, 5), { ok: false, reason: 'insufficient stock' })
  assert.equal(inv.get('a'), 1)
})
test('rejected order adds no revenue and no topSku', () => {
  inv.add('a', 1)
  order('a', 2, 5)
  assert.deepEqual(dailyReport(), { placed: 0, rejected: 1, revenue: 0, topSku: null })
})
test('unknown sku is rejected', () => {
  assert.equal(order('nope', 1, 1).ok, false)
  assert.equal(dailyReport().rejected, 1)
})
test('mixed placed and rejected', () => {
  inv.add('a', 3); inv.add('b', 1)
  order('a', 2, 4); order('b', 2, 9); order('b', 1, 2.5); order('a', 5, 1)
  assert.deepEqual(dailyReport(), { placed: 2, rejected: 2, revenue: 10.5, topSku: 'a' })
})
test('revenue rounds float noise 0.1 x 3', () => {
  inv.add('a', 3); order('a', 3, 0.1)
  assert.equal(dailyReport().revenue, 0.3)
})
test('revenue rounds 19.99 x 3', () => {
  inv.add('a', 3); order('a', 3, 19.99)
  assert.equal(dailyReport().revenue, 59.97)
})
test('revenue sums many orders to 2 decimals', () => {
  inv.add('a', 10)
  for (let i = 0; i < 10; i++) order('a', 1, 0.1)
  assert.equal(dailyReport().revenue, 1)
})
test('topSku by units, not by orders', () => {
  inv.add('a', 10); inv.add('b', 10)
  order('a', 1, 1); order('a', 1, 1); order('a', 1, 1); order('b', 5, 1)
  assert.equal(dailyReport().topSku, 'b')
})
test('topSku tie goes to alphabetically first', () => {
  inv.add('b', 5); inv.add('a', 5); inv.add('c', 5)
  order('c', 2, 1); order('b', 2, 1); order('a', 2, 1)
  assert.equal(dailyReport().topSku, 'a')
})
test('rejected units do not count toward topSku', () => {
  inv.add('a', 1); inv.add('b', 5)
  order('a', 100, 1); order('b', 2, 1)
  assert.equal(dailyReport().topSku, 'b')
})
test('resetReport clears the report only', () => {
  inv.add('a', 5); order('a', 2, 3); resetReport()
  assert.deepEqual(dailyReport(), { placed: 0, rejected: 0, revenue: 0, topSku: null })
  assert.equal(inv.get('a'), 3)
  order('a', 1, 3)
  assert.deepEqual(dailyReport(), { placed: 1, rejected: 0, revenue: 3, topSku: 'a' })
})
