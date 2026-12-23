# FreshFactory

Farm-sourced dairy ordering and delivery platform: a customer app, an operations app and one API.

## Requirements

- Node.js 24.11 or newer
- pnpm 10 (`corepack enable` or `npm install -g pnpm@10`)
- Docker, running

## Start locally

```sh
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm run setup
pnpm dev
```

In PowerShell, `cp` works the same way. `pnpm run setup` starts PostgreSQL and a local email inbox, applies migrations and adds default settings. Write it with `run`: plain `pnpm setup` is a different, built-in command.

| Service      | Address                        |
| ------------ | ------------------------------ |
| Customer app | http://localhost:5180          |
| Admin app    | http://localhost:5181          |
| API          | http://localhost:4010/api/v1   |
| API docs     | http://localhost:4010/api/docs |
| PostgreSQL   | localhost:5433                 |
| Email inbox  | http://localhost:8025          |

Emails are never really sent during development. Sign-in codes, invitations and reset links all appear in the email inbox.

After pulling changes, run `pnpm install`, compare your `apps/api/.env` with `.env.example`, and run `pnpm run setup` again.

### First staff account

Staff join by invitation. With `pnpm dev` running, invite the first Owner/Admin, then open the link from the email inbox:

```sh
pnpm staff invite-owner you@example.com
```

If someone loses both their phone and backup codes and no other Owner/Admin can help, run `pnpm staff reset-2fa them@example.com`.

### Google login

Google login stays hidden until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set in `apps/api/.env`. Create a free OAuth client of type "Web application" in Google Cloud and register this redirect address:

```text
http://localhost:5180/api/v1/auth/customer/callback/google
```

## Checks

| Command                 | What it does                                                 |
| ----------------------- | ------------------------------------------------------------ |
| `pnpm format`           | Formats all files                                            |
| `pnpm lint`             | Checks code quality                                          |
| `pnpm typecheck`        | Checks types                                                 |
| `pnpm test`             | Unit tests                                                   |
| `pnpm test:integration` | API tests against PostgreSQL, in separate test databases     |
| `pnpm build`            | Production builds                                            |
| `pnpm test:e2e`         | Browser tests in a separate database; run `pnpm build` first |

The first browser test run also needs `pnpm exec playwright install chromium`.

## Database changes

Edit `apps/api/prisma/schema.prisma`, then run `pnpm --filter @freshfactory/api db:migrate:new --name describe_change`. Commit the generated migration. Never edit one that has already been applied elsewhere.

## Documentation

Start with [the architecture](docs/ARCHITECTURE.md), then [the business rules](docs/BUSINESS_RULES.md), [database](docs/DATABASE.md) and [API](docs/API.md) guides.
