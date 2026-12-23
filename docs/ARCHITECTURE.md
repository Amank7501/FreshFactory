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

Planned additions: background jobs and the delivery app.
