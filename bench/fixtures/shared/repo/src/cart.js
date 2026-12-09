export function lineTotal(item) {
  return item.qty * item.price
}

export function applyDiscount() {
  throw new Error('not implemented')
}

export function applyTax() {
  throw new Error('not implemented')
}

export function checkout() {
  throw new Error('not implemented')
}
