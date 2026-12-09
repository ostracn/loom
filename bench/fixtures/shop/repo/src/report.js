import { get, skus } from './inventory.js'
import { orderCount } from './orders.js'

export function summary() {
  const all = skus()
  return { skus: all.length, units: all.reduce((s, k) => s + get(k), 0), orders: orderCount() }
}
