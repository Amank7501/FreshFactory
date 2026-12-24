# Architecture

One API with clear internal modules (a modular monolith), one PostgreSQL database, and separate web apps.

```text
Customer app ─┐
              ├─ /api on the same address ─> NestJS API ─> PostgreSQL
Admin app ────┘
```

| Folder               | Purpose                                              |
| -------------------- | ---------------------------------------------------- |
| `apps/api`           | Business rules, permissions and data access          |
| `apps/customer-web`  | Customer PWA                                         |
| `apps/admin-web`     | Staff app                                            |
| `packages/contracts` | Zod schemas and types shared by the API and web apps |
| `packages/ui`        | Theme, shared components and API client              |
| `packages/config`    | Shared TypeScript and ESLint settings                |
| `e2e`                | Browser tests                                        |

## Key choices

- **Same address for app and API.** Browsers call `/api` on the web app's own address, which forwards to the API. Login cookies then work without cross-site exceptions. Vite forwards locally; the demo will use a Cloudflare function.
- **The API starts without the database.** `/health/ready` then returns 503, so an outage is visible instead of a crash loop.
- **Settings are checked at startup.** A missing or invalid setting stops the API with a message that names it but never prints its value.
- **The PWA never caches API responses.** Prices, slots and orders always come from the server.

## Login and access

- **Customers and staff have separate logins**, with their own accounts, sessions and cookies. Better Auth asks for two-step verification only on password logins, so a shared login would let staff skip it with Google or an email code.
- **Customers** use Google or an email code. **Staff** join by invitation and use a password plus an authenticator app, every time.
- **Every API route states who may call it** with `@Public()`, `@CustomerOnly()` or `@StaffOnly()`. A route without one is refused.
- **Only listed login routes are open.** Anything else the auth library offers returns 404.
- Permissions per role are defined in `packages/contracts/src/staff.ts` and enforced by the API.
- Emails go through one `EmailSender`, which works with any SMTP provider.

Set `TRUST_PROXY_HOPS` to the real number of proxies on a server. Login limits use the caller's address, and a wrong value would let callers fake it or make everyone share one limit.

## Products and delivery

- **Shared slot rules.** `slotProblem` in `packages/contracts/src/delivery.ts` decides whether a slot can be booked and why not. Checkout must use the same function.
- **Prices are a history.** A price has a start time, and the latest one that has started applies. Only future prices can be cancelled.
- **Changes to one product or area run one at a time.** The service locks its row, and the audit record is saved in the same transaction.
- **Uploaded photos are rebuilt** as WebP, which removes hidden data such as location. File names are made by the server.
- Photos go through one `FileStorage`, so online storage can replace the local folder.
- Dates and cutoffs use India time (`business-time.ts`), whatever the server's or browser's time zone.

## Orders and payments

- **Places are counted, not stored.** Live orders and unpaid ones still in time hold a slot place and product quantity. `orders/capacity.ts` counts them, so there is no separate number to drift.
- **Placing an order locks** the customer, the area and the products, always in that order. Two people cannot take the last place, and two orders cannot block each other.
- **One function prices a cart** (`orders/price-cart.ts`), for both the cart page and the order.
- **The server never trusts the browser about money.** Every route to a confirmed payment goes through `PaymentsService.settle`, which asks the provider. See [Payments](PAYMENTS.md).
- **The ledger is append-only.** It keeps two accounts per customer: `ORDER` for orders and their payments, where a finished order adds up to zero, and `BALANCE` for prepaid money.
- **Background work** runs every minute through pg-boss in the same database, and sooner after a change. What is due is read from our own tables, so a lost or repeated job does no harm. It expires unpaid orders, checks payments, sends refunds and sends emails.
- The cart stays on the customer's device and holds only pack sizes and quantities.

## Plans, balance and supply

- **A planned delivery holds its place** like an order does, for the dates customers can already book. `orders/capacity.ts` counts both, so they never overbook together.
- **At the cutoff, a planned delivery becomes a normal order** and is paid from the balance in the same transaction. `PlanWorkService.order` does this every minute. The database allows one delivery per plan and date, and one charge per order.
- **The clock decides whether a delivery can change**, not whether the job has run. After downtime the job catches up, but never after the slot has started.
- **The balance is the sum of its ledger entries.** No total is stored. A database trigger refuses an entry that would take it below zero.
- **A payment is for an order or for adding money**, never both, and both go through `PaymentsService.settle`.
- **Unused money goes back to the payments it came from**, newest first. What the provider can no longer refund is paid by bank transfer, and only the reference is kept.
- **Demand is counted from orders and plans each time.** A confirmed supply plan is a saved record. Confirming again adds a version, and never changes an order.

## Farmers and milk

- **Fat, SNF and temperature are whole numbers**, in hundredths of a percent and tenths of a degree, so payments have no rounding surprises. The price, the amount and the limit checks are shared functions in `packages/contracts/src/farmers.ts`.
- **Changes for one farmer run one at a time.** Collections, decisions, rates and settlements lock the farmer's row.
- **A draft settlement holds no milk figures.** They are worked out from the records each time. Approving names the total the person saw, then saves a copy of every figure.
- **The database guards the money.** The collection is the key of a settlement line, so it cannot be paid for twice. Triggers accept only accepted milk of the same farmer, and refuse changes to settled milk, lines, history and ledger entries.
- **The farmer ledger is separate** from customer money. What is owed is the sum of its entries.
- **Bank and UPI details are encrypted** with AES-256-GCM and a key made from `DATA_SECRET`. Without that setting they cannot be saved. If it changes, they must be entered again, so back it up apart from the database.
- **Farmer documents are private** and need a permission for every read. Photos are rebuilt. A PDF cannot be cleaned, so browsers save it instead of opening it.
- The audit log says which personal fields of a farmer changed, not their values.

## Quality and batches

- **Release checks run in the API each time** (`batch-records.ts`), and the admin app shows the same list. A release saves the limits it was checked against.
- **Released packs go back on hold by themselves** when their milk, batch or tests change for the worse, in the same transaction as that change.
- **Locks are always taken in one order:** farmers, batches, then packs (in the order of their id) and material lots. This stops two people from using the same milk or packs, without deadlocks.
- **The database guards the links.** Triggers refuse unaccepted milk, more milk than was collected, more packs than were made, and changes to results and history.
- **An order is packed only from released packs.** The API explains what is missing and a trigger refuses the change. Older orders may have no link, so recalls and traces also list orders that possibly match.
- **A recall message names the number of customers the person saw**, and is refused if that number has changed. Each customer gets one message.
- **Test reports are private**, like farmer documents.

## Stock

- **Stock is counted, not stored.** `apps/api/src/stock/pack-counts.ts` adds up packs made, written off, in orders and delivered each time, so a saved total can never be wrong.
- **Write-offs are permanent records** in `stock_change`. Putting something back is a record with a negative amount. Triggers refuse taking more than there is, also when two people act at once.
- **Filling orders** locks the packs first and then links the earliest use-by dates. It can be repeated safely, because it only fills what is missing.

## Preparation and support

- **One set of rules decides when an order can move** (`order-steps.ts` in contracts). The API enforces it, and the admin app uses it to explain what is possible.
- **Staff send what they saw.** A status change names the status it starts from, and a ticket change carries a version, so two people cannot overwrite each other.
- **Asking for a refund never moves money.** Approving creates the refund, and the background work sends it. A database trigger keeps all refunds within the payment.
- **A replacement is a normal order that costs nothing.** It uses the same capacity checks and preparation queue.
- **Ticket photos are private.** They are served only after an ownership or permission check, and are deleted some time after the ticket is solved.
- **Searches stay out of the address bar and logs**, because they contain names, emails and phone numbers.
- Dashboard numbers are counted from the orders, payments and refunds each time.

Planned additions: the delivery app.
