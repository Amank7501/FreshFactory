# API

Base path: `/api/v1`. Interactive docs run at `/api/docs`, except in production.

| Endpoint                                                                                    | Purpose                                                    |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /health/live`                                                                          | The API process is running                                 |
| `GET /health/ready`                                                                         | The database is reachable; returns 503 when it is not      |
| `GET /config`                                                                               | Public settings for the web apps                           |
| `GET, PATCH /me`, `POST /me/consents`                                                       | Customer profile and accepted terms                        |
| `/me/addresses`                                                                             | Customer addresses                                         |
| `GET /catalogue/products`, `/catalogue/products/:slug`                                      | Published products with current prices                     |
| `GET /serviceability?pincode=`                                                              | Whether we deliver to a pincode                            |
| `GET /delivery-options?pincode=`                                                            | Dates and slots, with each cutoff and why a slot is closed |
| `GET /media/:key`                                                                           | Product photos                                             |
| `/admin/categories`, `/admin/products`, `/admin/variants`, `/admin/prices`, `/admin/images` | Product management                                         |
| `/admin/zones`, `/admin/slots`, `/admin/delivery-settings`                                  | Delivery areas, slots and dates shown                      |
| `GET /staff/me`                                                                             | Signed-in staff member                                     |
| `/staff`, `/staff-invitations`                                                              | Staff management, Owner/Admin only                         |
| `GET /audit-events`                                                                         | Audit log, Owner/Admin only                                |
| `/auth/customer/*`, `/auth/staff/*`                                                         | Login, handled by Better Auth                              |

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
