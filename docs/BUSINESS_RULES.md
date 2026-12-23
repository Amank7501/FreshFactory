# Business Rules

These are the rules the software must enforce.

## Ordering

- Customers order at least one day ahead, before a configurable cutoff.
- Default windows are 6-8 AM and 4-6 PM. Slots, capacity and cutoffs are configurable.
- Delivery is limited to active service zones, checked at address selection and again at checkout.
- Checkout reserves slot capacity and the daily product limit atomically.
- An order keeps the prices agreed when it was placed.
- Only a server-verified payment marks an order as paid.
- An unpaid order holds its place for a configurable time, 15 minutes by default. A customer has one unpaid order at a time.
- A payment that arrives late confirms the order only if it could still be placed and the customer has not started another order instead. Otherwise it is refunded.
- Customers can cancel until the slot cutoff for a full refund. After that, only an Owner/Admin can cancel, with a reason.
- Orders cannot be edited, and refunds are always for the full amount.

## Products and delivery areas

- A product needs an active pack size with a current price before it can be published.
- Customers never see drafts, hidden packs, future prices, limits or capacity.
- Prices include any tax. A past price cannot be changed or removed.
- The daily limit covers all pack sizes together. A limit for one date replaces the usual one, and 0 means not available.
- A pincode belongs to one delivery area.
- One date can be closed or given a different capacity without changing the weekly slot.
- Customers can save an address outside the delivery areas, but it is marked as not served.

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
- Owner/Admin manages products, prices and areas. Operations Manager can change daily limits and single dates. Support can only view them. Both can view orders.
- There is always at least one active Owner/Admin.
- Staff account changes are recorded with a reason. Product and delivery changes are recorded too. Records cannot be erased.
- Customers see only their own data, and delivery partners only their assigned stops.
