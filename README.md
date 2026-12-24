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

### Products and delivery areas

Add your own in the admin app, or run `pnpm db:sample` for an example product and an area with pincode 560100. It adds nothing if products or areas already exist.

Uploaded photos are kept in `apps/api/media`, which Git ignores. Set `MEDIA_DIR` to use another folder.

### Payments

With the settings in `.env.example`, orders use a pretend payment page and no money moves. To use Razorpay test mode, follow [the payments guide](docs/PAYMENTS.md). It also covers plans paid from a prepaid balance.

### Farmers and milk

Before milk can be accepted, an Owner/Admin sets the limits at the bottom of the Collection page. Saving a farmer's bank or UPI details also needs `DATA_SECRET` in `apps/api/.env`; copy it from `.env.example`.

### Batches and quality

Before packs can be released, an Owner/Admin adds a processor, the processing rules of each product and any extra tests under Quality settings. The app has no default safety values.

### Stock

An order can be packed only when all of its packs come from a released batch. Open Preparation and press "Fill orders from stock". Materials, recipes and storage places under Stock are optional.

### Google login

Optional, and hidden until its keys are set. Follow [the Google login guide](docs/GOOGLE_LOGIN.md).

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
