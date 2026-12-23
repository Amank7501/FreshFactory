# Business Rules

These are the rules the software must enforce.

## Ordering

- Customers order at least one day ahead, before a configurable cutoff.
- Default windows are 6-8 AM and 4-6 PM. Slots, capacity and cutoffs are configurable.
- Delivery is limited to active service zones, checked at address selection and again at checkout.
- Checkout reserves slot capacity and the daily product limit atomically.
- An order keeps the prices agreed when it was placed.
- Only a server-verified payment marks an order as paid.

## Subscriptions

- Each scheduled date creates at most one order.
- Each delivery is debited once from the customer's prepaid balance.
- Changes apply only before the cutoff.

## Quality and stock

- Rejected, held, expired or unreleased stock can never be allocated to an order.
- Batches are allocated after QC release, and the same unit is never allocated twice.
- Every finished batch traces back to its milk lots and forward to its orders.
- Quality records are corrected with an audited amendment, never overwritten.

## Access

- Staff roles: Owner/Admin, Operations Manager, QC Operator, Delivery Partner, Support.
- Staff join only by invitation and must use two-step verification.
- Deactivating someone, changing their role or resetting their 2FA signs them out at once.
- There is always at least one active Owner/Admin.
- Staff changes are recorded with a reason and cannot be erased.
- Customers see only their own data, and delivery partners only their assigned stops.
