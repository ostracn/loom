import { remove } from './inventory.js'

const orders = []

export function placeOrder(lines) {
  for (const { sku, qty } of lines) remove(sku, qty)
  const id = orders.length + 1
  orders.push(id)
  return id
}

export function orderCount() {
  return orders.length
}

export function resetOrders() {
  orders.length = 0
}
