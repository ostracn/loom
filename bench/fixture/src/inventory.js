const stock = new Map()

export function reset() {
  stock.clear()
}

export function get(sku) {
  return stock.get(sku) ?? 0
}

export function add(sku, n) {
  stock.set(sku, get(sku) + n)
  return get(sku)
}

export function remove(sku, n) {
  if (get(sku) < n) throw new Error('cannot remove')
  stock.set(sku, get(sku) - n)
  return get(sku)
}

export function skus() {
  return [...stock.keys()]
}
