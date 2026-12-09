# Task: cart checkout

src/cart.js has a working `lineTotal(item)` (item = { sku, qty, price }, returns qty * price) and three stubs that throw "not implemented": `applyDiscount`, `applyTax`, `checkout`.

All three functions live in src/cart.js and are written by three different agents at the same time, so they all edit the same file. Do not remove or change `lineTotal` or the other agents' functions.

## Observable behaviour (only this is checked)

`checkout(items, { code, region })` returns `{ subtotal, discount, tax, total }`, every amount rounded to cents.

- subtotal = sum of `lineTotal` over items.
- Discount codes: `SAVE10` = 10% off the subtotal, `FLAT5` = 5 off (never more than the subtotal, so never below 0), unknown or missing code = 0.
- Tax by region: `CA` 0.0725, `NY` 0.04, anything else 0. Tax applies to (subtotal - discount).
- total = subtotal - discount + tax.
- `checkout` must call `applyDiscount` and `applyTax` (not reimplement them).

## Not specified

The signatures and return shapes of `applyDiscount` and `applyTax` are NOT specified. The agents must agree on them between themselves before writing code.

Each agent also writes its own test file in test/.
