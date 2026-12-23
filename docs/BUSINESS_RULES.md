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
- Customers can cancel until the slot cutoff for a full refund. After that, only an Owner/Admin can cancel, with a reason. A delivered order cannot be cancelled.
- Orders cannot be edited.

## Preparation

- Paid orders move through Confirmed, Preparing, Packed and Delivered, one step at a time.
- Preparing starts only after the cutoff, and Delivered only on or after the delivery date.
- Going back a step needs a reason. Both changes stay in the history.

## Support and refunds

- Customers can report a problem from confirmation until a configurable time after delivery, 7 days by default. An order has one open ticket at a time.
- Quality problems are marked urgent. Staff must still follow the food safety procedure; the software does not replace it.
- A reply to a recently solved ticket opens it again.
- Staff notes, refund reasons and status reasons are never shown to customers.
- Support and Operations Manager can ask for a refund of any amount left on the payment. Only an Owner/Admin can approve it.
- All refunds together never exceed the payment, and go back to the original payment method, or to the balance for a plan order.
- A replacement is free, holds only items from the original order, and needs an open slot. It does not count as a sale.
- Ticket photos are private and deleted a configurable time after the ticket is solved, 180 days by default.
- Sales are order payments received and plan deliveries charged, and refunds are refunds completed, by date in the business timezone. Net is the difference. Only an Owner/Admin sees them.

## Products and delivery areas

- A product needs an active pack size with a current price before it can be published.
- Customers never see drafts, hidden packs, future prices, limits or capacity.
- Prices include any tax. A past price cannot be changed or removed.
- The daily limit covers all pack sizes together. A limit for one date replaces the usual one, and 0 means not available.
- A pincode belongs to one delivery area.
- One date can be closed or given a different capacity without changing the weekly slot.
- Customers can save an address outside the delivery areas, but it is marked as not served.

## Subscriptions

- A plan is one pack size, a quantity, weekdays, a slot and an address.
- Each scheduled date creates at most one order, at the cutoff.
- Each delivery is charged once to the customer's prepaid balance, with the normal delivery fee and the price in force at the cutoff. The smallest-order rule does not apply.
- Skipping, changing and pausing apply only before the cutoff. A delivery past its cutoff still arrives, even when the plan is cancelled.
- A planned delivery holds its place. Without a free place it keeps trying until the cutoff.
- A delivery that cannot be made, or that the balance does not cover in full, is not charged. The customer is told why.
- After a configurable number of deliveries in a row missed for a low balance, 3 by default, the plan pauses until the customer resumes it.
- A pause has an end date, at most 60 days ahead by default. The customer is reminded before deliveries start again.
- Customers with a plan are told about a price change.

## Prepaid balance

- Only a server-verified payment adds money. By default a customer adds ₹100 to ₹5,000 at a time and holds up to ₹10,000.
- The balance pays only for plan deliveries, never goes below zero and never expires.
- Money for a cancelled or refunded plan order goes back to the balance.
- Unused money is returned on request, after an Owner/Admin approves.
- Only an Owner/Admin can correct a balance, with a reason. The customer is told.
- Adding money is not a sale. A plan delivery is a sale when it is charged.
- Starting plans and adding money are switched off in production unless turned on there.

## Supply planning

- Milk needed is the ordered amount, times the milk used per litre, kilogram or piece, plus a buffer, 5% by default.
- A product without a milk figure is listed as missing, never counted as zero.
- Supply is confirmed only after the cutoff, once every plan delivery is handled. A correction needs a reason.

## Quality and stock

- Rejected, held, expired or unreleased stock can never be allocated to an order.
- Batches are allocated after QC release, and the same unit is never allocated twice.
- Every finished batch traces back to its milk lots and forward to its orders.
- Quality records are corrected with an audited amendment, never overwritten.

## Access

- Staff roles: Owner/Admin, Operations Manager, QC Operator, Delivery Partner, Support.
- Staff join only by invitation and must use two-step verification.
- Deactivating someone, changing their role or resetting their 2FA signs them out at once.
- Owner/Admin manages products, prices and areas. Operations Manager can change daily limits and single dates. Support can only view them. Both can view orders, customers, plans and balances, handle tickets, skip, pause or cancel a plan with a reason, and ask for unused money to be returned. Operations Manager can also prepare orders, send replacements and plan supply.
- There is always at least one active Owner/Admin.
- Staff account changes are recorded with a reason. Product and delivery changes are recorded too. Records cannot be erased.
- Customers see only their own data, and delivery partners only their assigned stops.
