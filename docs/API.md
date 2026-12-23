# API

Base path: `/api/v1`. Interactive docs run at `/api/docs`, except in production.

| Endpoint            | Purpose                                               |
| ------------------- | ----------------------------------------------------- |
| `GET /health/live`  | The API process is running                            |
| `GET /health/ready` | The database is reachable; returns 503 when it is not |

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
