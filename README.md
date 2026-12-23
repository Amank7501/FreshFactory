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

In PowerShell, `cp` works the same way. `pnpm run setup` starts PostgreSQL, applies migrations and adds default settings. Write it with `run`: plain `pnpm setup` is a different, built-in command.

| Service      | Address                        |
| ------------ | ------------------------------ |
| Customer app | http://localhost:5180          |
| Admin app    | http://localhost:5181          |
| API          | http://localhost:4010/api/v1   |
| API docs     | http://localhost:4010/api/docs |
| PostgreSQL   | localhost:5433                 |

## Checks

| Command                 | What it does                                                             |
| ----------------------- | ------------------------------------------------------------------------ |
| `pnpm format`           | Formats all files                                                        |
| `pnpm lint`             | Checks code quality                                                      |
| `pnpm typecheck`        | Checks types                                                             |
| `pnpm test`             | Unit tests                                                               |
| `pnpm test:integration` | API tests against PostgreSQL, in a separate `freshfactory_test` database |
| `pnpm build`            | Production builds                                                        |
| `pnpm test:e2e`         | Browser tests; run `pnpm build` and `pnpm test:integration` first        |

The first browser test run also needs `pnpm exec playwright install chromium`.

## Database changes

Edit `apps/api/prisma/schema.prisma`, then run `pnpm --filter @freshfactory/api db:migrate:new --name describe_change`. Commit the generated migration. Never edit one that has already been applied elsewhere.

## Documentation

Start with [the architecture](docs/ARCHITECTURE.md), then [the business rules](docs/BUSINESS_RULES.md), [database](docs/DATABASE.md) and [API](docs/API.md) guides.
