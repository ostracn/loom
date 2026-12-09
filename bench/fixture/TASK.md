# Task

Small shop library in `src/` (ESM, no dependencies, tests with `node --test`).

Add the following. Everything listed here is checked by acceptance tests.

1. `reserve(sku, n)` in `src/inventory.js`, exported. If current stock is below `n` it throws
   `RangeError('insufficient stock')` and changes nothing. Otherwise it removes `n` units and returns the
   remaining stock for that sku. An unknown sku has stock 0.
2. `placeOrder(lines)` in `src/orders.js` (lines is `[{ sku, qty }]`) must reserve every line atomically:
   all lines succeed or none do. If any line is short, throw `RangeError('insufficient stock')`, leave all
   stock untouched and do not count an order. The same sku may appear on several lines; their quantities add up.
   On success return `{ id, lines }` where `id` is a positive integer, increasing with each successful order,
   and `lines` is the lines that were ordered. An empty `lines` array is a valid order.
3. `lowStock(threshold)` in `src/report.js`, exported. Returns the skus whose stock is strictly below
   `threshold`, sorted alphabetically, as an array of strings. Skus that were added and later drained to 0 count.
4. `summary()` must keep working and its `orders` field must count successful orders only.
5. Add tests for all of the above under `test/`. `node --test` must pass.

Existing helpers you may use: `reset, get, add, remove, skus` in inventory, `orderCount, resetOrders` in orders.
