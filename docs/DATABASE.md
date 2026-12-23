# Database

PostgreSQL 17, managed with Prisma 7 migrations in `apps/api/prisma/migrations`.

## Conventions

- Tables and columns use `snake_case`; Prisma models use `PascalCase` and `camelCase`.
- Times use `timestamptz` and are stored in UTC.
- Money is an integer number of paise.
- Rules that protect data, such as uniqueness and references, are also database constraints.

## Tables

| Table         | Purpose                                                                 |
| ------------- | ----------------------------------------------------------------------- |
| `app_setting` | Business defaults that can change without a release: timezone, currency |

The seed adds missing settings and never overwrites existing values.
