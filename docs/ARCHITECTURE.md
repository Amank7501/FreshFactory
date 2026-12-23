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

Planned additions: background jobs and the delivery app.
