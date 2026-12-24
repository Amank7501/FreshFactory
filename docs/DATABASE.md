# Database

PostgreSQL 17, managed with Prisma 7 migrations in `apps/api/prisma/migrations`.

## Conventions

- Tables and columns use `snake_case`; Prisma models use `PascalCase` and `camelCase`.
- Times use `timestamptz` and are stored in UTC.
- Money is an integer number of paise.
- Rules that protect data, such as uniqueness and references, are also database constraints.

## Tables

| Table                                                     | Purpose                                                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `app_setting`                                             | Business defaults that can change without a release: timezone, currency                                                   |
| `customer` and `customer_*`                               | Customer accounts, sessions, login records and accepted terms                                                             |
| `address`                                                 | Delivery addresses; a partial unique index allows one default per customer                                                |
| `staff` and `staff_*`                                     | Staff accounts, sessions, two-step verification and invitations                                                           |
| `audit_event`                                             | Who changed what and why; a trigger rejects updates and deletes                                                           |
| `category`, `product`, `product_variant`, `product_image` | Products, their pack sizes and photos                                                                                     |
| `variant_price`                                           | Price history; the latest price that has started applies                                                                  |
| `product_daily_limit`                                     | Limits for single dates, replacing the product's usual one                                                                |
| `delivery_zone`, `zone_pincode`                           | Delivery areas; a pincode belongs to one area                                                                             |
| `delivery_slot`, `slot_exception`                         | Weekly slots, and dates that are closed or have another capacity                                                          |
| `customer_order`, `order_item`, `order_event`             | Orders with their own copy of prices, address and slot, and their history                                                 |
| `payment`, `refund`                                       | One payment per order or top-up, and its full or partial refunds, which can never add up to more                          |
| `payment_event`                                           | Provider messages already handled, without their content                                                                  |
| `ledger_entry`                                            | Customer money movements for orders and balances; a trigger keeps balances valid, and another rejects updates and deletes |
| `notification`                                            | In-app messages, also used as the list of emails to send                                                                  |
| `refund_request`                                          | Who asked for a refund, who decided, and why                                                                              |
| `ticket`, `ticket_message`, `ticket_photo`                | Problems reported by customers. Staff notes are messages marked as notes                                                  |
| `subscription`, `subscription_delivery`                   | Plans, and one row per plan and date with its state and any problem                                                       |
| `top_up`, `balance_return`                                | Money being added to a balance, and requests to return it                                                                 |
| `supply_plan`, `supply_plan_line`                         | Confirmed demand and milk, one version per confirmation                                                                   |
| `farmer`, `farmer_rate`                                   | Farmers, and their price history; the latest rate that has started applies                                                |
| `farmer_payment_detail`                                   | Bank or UPI details, encrypted by the API                                                                                 |
| `farmer_document`                                         | Private files, their expiry and who checked them                                                                          |
| `milk_collection`, `milk_collection_event`                | Milk from one farmer with its readings, and its history, which cannot be edited                                           |
| `farmer_settlement`, `settlement_adjustment`              | A period to pay, and its corrections                                                                                      |
| `settlement_line`                                         | A copy of every figure of one collection; it cannot be edited                                                             |
| `farmer_ledger_entry`                                     | Money owed and paid to farmers; it cannot be edited                                                                       |
| `rate_limit`, `action_limit`                              | Login limits per network address and per email                                                                            |

Phone numbers are stored as `+91XXXXXXXXXX`. They are not unique, because they are not verified and a family may share one.

Sizes and daily limits are whole numbers in the product's unit: millilitres, grams or pieces. Slot times and cutoffs are minutes after midnight in India, and weekdays run from 0 (Sunday) to 6.

Fat and SNF are hundredths of a percent, so 425 is 4.25%. Temperatures are tenths of a degree, and milk is in millilitres.

The `pgboss` schema belongs to the background job library, which creates and updates it.

The seed adds missing settings and never overwrites existing values.
