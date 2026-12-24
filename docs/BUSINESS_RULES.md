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

## Farmers and milk collection

- Each collection has its own number, comes from one farmer and is never mixed or split.
- New milk waits for a decision. Only accepted milk counts as usable and is paid for.
- Accepting needs litres, temperature, fat and SNF (milk solids other than fat), all inside the limits. Outside them, milk can only be held or rejected.
- There are no default limits. Until an Owner/Admin sets them, milk can be recorded but not accepted.
- Holding, rejecting and changing a decision need a reason.
- A correction needs a reason and keeps the old values. Changed litres, readings or dates need a new decision. Adding a missing reading needs no reason.
- An inactive farmer cannot bring new milk. Past records and unpaid money stay.
- Milk is matched to the delivery date it is for, and compared with that date's confirmed supply plans.
- A document marked as checked was read by a staff member. The app does not confirm it with any authority.

## Paying farmers

- Price per litre = base price + fat difference x fat step + SNF difference x SNF step. Differences are counted in steps of 0.1 from the farmer's standard. With both steps at zero, the price is flat.
- The price is rounded to the nearest paisa and is never below zero. The amount is accepted litres times that price, rounded the same way.
- The latest rate that has started on the collection date applies.
- A settlement includes every accepted, unsettled collection up to its last day, also from before its first day, so milk accepted late is not forgotten.
- A farmer has one draft at a time. Corrections need a reason, and the total cannot be below zero.
- Approving saves every figure and locks the milk. Later mistakes are corrected in the next settlement.
- Milk is never in two settlements. The payment is made outside the app and recorded with its reference.

## Quality and batches

- There are no default limits, tests or shelf lives. An Owner/Admin enters them, from a processor or food-safety professional.
- Milk also needs to pass every required extra test before it is accepted.
- A batch is one processing run of one product. It uses only accepted milk, and never more than was collected.
- Packs of a batch cannot hold more than it produced. The use-by date is the packing date plus the shelf life. It can be earlier with a reason, never later.
- Packs wait until someone releases them. Release needs accepted milk, a valid processor licence, heating and cooling inside the limits, every required test passed, a use-by date that has not passed, and no recall.
- After a failed batch test, only an Owner/Admin can release, even if a repeated test passes. Repeating a test needs a reason, and the first result stays.
- Released packs go back on hold when their record is corrected, their milk is held or rejected, or a test fails.
- Only released packs that last until the delivery date can be linked to an order. An order can be marked as packed only when every pack in it has a released batch.
- Records are corrected with a reason and the old values are kept.

## Stock and materials

- Stock is what was made, less what was written off and delivered. Free packs are released, not expired and not in an order.
- Filling a date's orders takes the packs that expire first, and only packs that last until the delivery date. The earliest date and oldest order go first.
- Packs of a packed order stay in it. Move the order back to Preparing to change them.
- Milk, unpacked product, packs and materials are written off with a kind and a reason. A mistake is put back with its own record, and nothing is erased. Packs in an order cannot be written off.
- Recalled packs are not in stock. They are counted in their recall.
- Other materials are optional. They are received by lot, and used in a batch by lot. Changing the materials of a batch puts its released packs on hold. Expired materials cannot be used.
- The production plan compares orders and plans with free packs for a number of days. It adds the usual milk buffer.
- An Owner/Admin or Operations Manager sets how early to warn before packs expire and how many days to plan.

## Recalls

- A recall starts from milk, a batch or packs, and blocks every pack made from it for good. It cannot be undone.
- It lists orders linked to those packs, and separately orders that possibly have them because no batch was recorded. That can only be older orders.
- An Owner/Admin decides about the message. It goes once to each customer whose order was packed or delivered.
- It can be closed once every pack is counted as kept aside, destroyed or not recovered.

## Access

- Staff roles: Owner/Admin, Operations Manager, QC Operator, Delivery Partner, Support.
- Staff join only by invitation and must use two-step verification.
- Deactivating someone, changing their role or resetting their 2FA signs them out at once.
- Owner/Admin manages products, prices and areas. Operations Manager can change daily limits and single dates. Support can only view them. Both can view orders, customers, plans and balances, handle tickets, skip, pause or cancel a plan with a reason, and ask for unused money to be returned. Operations Manager can also prepare orders, send replacements and plan supply.
- Owner/Admin, Operations Manager and QC Operator see farmers and record milk. Only Owner/Admin and QC Operator decide about it. One person may do both, and both names are kept.
- Owner/Admin and Operations Manager change farmers, open their documents and prepare settlements. Only an Owner/Admin sets rates and limits, approves and marks as paid.
- Owner/Admin, Operations Manager and QC Operator view and record batches and tests, and start recalls. Only Owner/Admin and QC Operator release or reject packs. The same three view stock, receive materials and write stock off. Only Owner/Admin and Operations Manager link packs to orders, fill orders from stock, and set materials, recipes and storage places. Only an Owner/Admin changes quality settings, messages customers and closes recalls.
- QC Operators see order numbers in a trace or recall, but no customer details.
- Only an Owner/Admin sees a farmer's bank or UPI details. Each look and change is recorded, without the values.
- There is always at least one active Owner/Admin.
- Staff account changes are recorded with a reason. Product and delivery changes are recorded too. Records cannot be erased.
- Customers see only their own data, and delivery partners only their assigned stops.
