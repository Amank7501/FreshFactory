# API

Base path: `/api/v1`. Interactive docs run at `/api/docs`, except in production.

| Endpoint                                                                                       | Purpose                                                            |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `GET /health/live`                                                                             | The API process is running                                         |
| `GET /health/ready`                                                                            | The database is reachable; returns 503 when it is not              |
| `GET /config`                                                                                  | Public settings for the web apps                                   |
| `GET, PATCH /me`, `POST /me/consents`                                                          | Customer profile and accepted terms                                |
| `/me/addresses`                                                                                | Customer addresses                                                 |
| `GET /catalogue/products`, `/catalogue/products/:slug`                                         | Published products with current prices                             |
| `GET /serviceability?pincode=`                                                                 | Whether we deliver to a pincode                                    |
| `GET /delivery-options?pincode=`                                                               | Dates and slots, with each cutoff and why a slot is closed         |
| `GET /media/:key`                                                                              | Product photos                                                     |
| `/admin/categories`, `/admin/products`, `/admin/variants`, `/admin/prices`, `/admin/images`    | Product management                                                 |
| `/admin/zones`, `/admin/slots`, `/admin/delivery-settings`                                     | Delivery areas, slots and dates shown                              |
| `POST /cart/quote`                                                                             | Current prices, total and problems for a cart                      |
| `/orders`, `/orders/:id/cancel`                                                                | Customer orders                                                    |
| `/orders/:id/payment`, `/orders/:id/payment/verify`                                            | Start a payment, then ask the server to check it                   |
| `/subscriptions`, with `/pause`, `/resume` and `/cancel`                                       | A customer's own plans                                             |
| `PUT /subscriptions/:id/deliveries/:date`                                                      | Skipping or changing one date                                      |
| `/balance`, `/balance/top-ups`, `/balance/returns`                                             | A customer's prepaid money, adding to it and asking for it back    |
| `/me/notifications`                                                                            | Customer messages                                                  |
| `POST /webhooks/razorpay`                                                                      | Signed messages from Razorpay                                      |
| `/tickets`, `/tickets/:id/messages`, `/tickets/:id/photos`                                     | A customer's own tickets                                           |
| `/admin/orders`, `/admin/order-settings`                                                       | Order search, cancelling with a refund, and order settings         |
| `POST /admin/orders/status`, `/admin/preparation`                                              | Moving orders through preparation, and what to pack                |
| `/admin/orders/:id/refund-requests`, `/admin/refund-requests`                                  | Asking for, approving and declining refunds                        |
| `POST /admin/orders/:id/replacement`                                                           | Sending items again for free                                       |
| `/admin/tickets`, `/admin/support-settings`                                                    | Ticket handling and its limits                                     |
| `/admin/subscriptions`, `/admin/subscription-settings`                                         | Plan search, changes for a customer, and plan and balance settings |
| `/admin/customers/:id/balance`, `/admin/balance-returns`                                       | Balances, corrections, and requests to return unused money         |
| `/admin/demand`, `/admin/supply-plans`, `/admin/products/:id/milk`                             | What is needed for a date, the milk for it, and confirming it      |
| `/admin/farmers`, with `/documents`, `/rates`, `/account` and `/payment-details`               | Farmers, their files, prices, money and encrypted bank details     |
| `/admin/collections`, with `/decision`                                                         | Recording, correcting and deciding about milk                      |
| `/admin/collections/summary`, `/admin/collections/overview`                                    | Litres by farmer and date, and milk needed, accepted and waiting   |
| `/admin/collection-settings`                                                                   | Limits for accepting milk, settlement period and document warning  |
| `/admin/settlements`, with `/adjustments`, `/approve` and `/pay`                               | Paying farmers for accepted milk                                   |
| `/admin/quality-settings`, `/admin/quality-tests`, `/admin/processors`, `/admin/process-rules` | Tests and limits, processors, and heating, cooling and shelf life  |
| `/admin/collections/:id/quality`, `/admin/collections/:id/results`                             | Extra tests of milk, and the batches it went into                  |
| `/admin/batches`, with `/packs`, `/results`, `/overview` and `/usable-milk`                    | Processing batches, their packs and tests                          |
| `/admin/pack-batches/:id`, with `/hold` and `/decision`                                        | Correcting, holding, releasing and rejecting packs                 |
| `/admin/quality-results/:id/report`                                                            | A private test report                                              |
| `/admin/batch-links`, `/admin/orders/:id/packs`                                                | Which packs went into which orders                                 |
| `/admin/stock/packs`, `/bulk`, `/overview`, `/plan` and `/changes`                             | Stock, what to make, and write-offs                                |
| `/admin/stock/fill-orders`                                                                     | Filling the orders of a date from free packs                       |
| `/admin/stock/settings`, `/admin/stock/packs/:id/place`, `/admin/storage-places`               | Stock settings and storage places                                  |
| `/admin/materials`, with `/lots`, and `/admin/recipes`                                         | Other materials, their lots, and what each product needs           |
| `/admin/batches/:id/inputs`                                                                    | Materials and by-products of a batch                               |
| `/admin/trace`                                                                                 | Everything connected to a milk, batch, pack or order number        |
| `/admin/recalls`, with `/notes`, `/packs`, `/messages` and `/close`                            | Recalls                                                            |
| `/admin/customers`                                                                             | Customer search and details                                        |
| `/admin/dashboard`, `/admin/sales`                                                             | Work to do, and sales totals                                       |
| `GET /staff/me`                                                                                | Signed-in staff member                                             |
| `/staff`, `/staff-invitations`                                                                 | Staff management, Owner/Admin only                                 |
| `GET /audit-events`                                                                            | Audit log, Owner/Admin only                                        |
| `/auth/customer/*`, `/auth/staff/*`                                                            | Login, handled by Better Auth                                      |

## Responses

Success returns the data directly. Lists return `{ "items": [], "nextCursor": null }`.

Every error has the same shape:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields are invalid.",
    "details": [{ "path": "item.quantity", "message": "Too small" }],
    "requestId": "..."
  }
}
```

Codes are listed in `packages/contracts/src/errors.ts`. The `requestId` also appears in the `x-request-id` header and the logs. Unexpected errors return a generic message, and their details are only logged.
