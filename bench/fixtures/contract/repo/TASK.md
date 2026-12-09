# Task

Small shop library in `src/` (ESM, no dependencies, tests with `node --test`). `src/inventory.js` already works
(`reset, get, add, remove`; `remove` throws `RangeError` when stock is short). Three files are stubs:
`src/events.js`, `src/orders.js`, `src/report.js`.

The three files are written by three different agents at the same time. They are connected through an in-process
event bus: `orders.js` publishes events to it and `report.js` subscribes to it. `report.js` must compute everything
ONLY from the events it receives, never by reading `orders.js` or `inventory.js` state.

**The event names, the payload shape and the bus API are NOT specified. Agree on them between you** (for example by
messaging each other) before finishing. Whatever you choose, the behaviour below must hold end to end.

## Observable behaviour (checked by acceptance tests)

- `placeOrder({ sku, qty, price })` in `src/orders.js`. `qty` is a positive integer, `price` is the unit price.
  - If `inventory` has at least `qty` of `sku`: remove the stock, publish an event for a placed order and return
    `{ ok: true, id }`. `id` is a positive integer, increasing with each placed order.
  - Otherwise: change nothing, publish an event for a rejected order and return
    `{ ok: false, reason: 'insufficient stock' }`. It never throws for a short stock.
- `dailyReport()` in `src/report.js` returns `{ placed, rejected, revenue, topSku }`:
  - `placed`, `rejected`: counts of placed and rejected orders since the last `resetReport()`.
  - `revenue`: sum of `qty * price` over placed orders only, rounded to 2 decimals (rejected orders add nothing).
    For example 3 units at 0.1 gives 0.3, and 3 units at 19.99 gives 59.97.
  - `topSku`: the sku with the most units in placed orders; on a tie the alphabetically first sku; `null` when
    nothing was placed. Rejected orders do not count.
  - With no orders it returns `{ placed: 0, rejected: 0, revenue: 0, topSku: null }`.
- `resetReport()` in `src/report.js` clears the report back to empty. It does not touch inventory or the bus.
- A report only sees orders placed while `src/report.js` has been imported, so it must start listening when the
  module is imported (a test imports both `orders.js` and `report.js` before placing orders).
- Each agent adds tests for its own file under `test/`. `node --test` must pass.
