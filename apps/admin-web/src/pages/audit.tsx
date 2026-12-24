import {
  auditEventSchema,
  collectionStatusLabels,
  documentTypeLabels,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  listOf,
  orderStatusLabels,
  packStatusLabels,
  productStatusLabels,
  staffRoleLabels,
  staffRoleSchema,
  subscriptionStatusLabels,
  ticketStatusLabels,
  type AuditEvent,
  type CollectionStatus,
  type FarmerDocumentType,
  type OrderStatus,
  type PackStatus,
  type ProductStatus,
  type SubscriptionStatus,
  type TicketStatus,
} from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading } from '@freshfactory/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { batchFieldLabels, showBatchField } from '../batches.js';
import { milkFieldLabels, showMilkField } from '../milk.js';
import { weekdayNames } from '../weekdays.js';

const actionLabels: Record<string, string> = {
  'staff.invited': 'Invited',
  'staff.invitation_revoked': 'Cancelled invitation for',
  'staff.joined': 'Joined as staff:',
  'staff.updated': 'Changed',
  'staff.two_factor_reset': 'Reset 2FA of',
  'category.created': 'Added category',
  'category.updated': 'Changed category',
  'product.created': 'Added product',
  'product.updated': 'Changed product',
  'product.status_changed': 'Changed status of',
  'product.limit_changed': 'Changed daily limit of',
  'product.date_limit_changed': 'Changed limit for',
  'product.image_added': 'Added a photo to',
  'product.image_removed': 'Removed a photo from',
  'pack.created': 'Added pack',
  'pack.updated': 'Changed pack',
  'price.added': 'Set price of',
  'price.cancelled': 'Cancelled future price of',
  'zone.created': 'Added delivery area',
  'zone.updated': 'Changed delivery area',
  'slot.created': 'Added slot',
  'slot.updated': 'Changed slot',
  'slot.date_changed': 'Changed one date for',
  'delivery.settings_updated': 'Changed',
  'order.cancelled': 'Cancelled order',
  'order.settings_updated': 'Changed',
  'order.status_changed': 'Changed status of order',
  'order.replaced': 'Sent a free replacement for order',
  'refund.requested': 'Asked for a refund on order',
  'refund.approved': 'Approved a refund on order',
  'refund.declined': 'Declined a refund on order',
  'ticket.updated': 'Changed ticket',
  'ticket.solved': 'Solved ticket',
  'support.settings_updated': 'Changed',
  'plan.paused': 'Paused plan',
  'plan.cancelled': 'Cancelled plan',
  'plan.date_skipped': 'Skipped one date of plan',
  'plan.date_changed': 'Brought back one date of plan',
  'subscription.settings_updated': 'Changed',
  'balance.adjusted': 'Corrected the balance of',
  'balance.return_requested': 'Asked to return balance money to',
  'balance.return_approved': 'Approved returning balance money to',
  'balance.return_declined': 'Declined returning balance money to',
  'supply.confirmed': 'Confirmed supply for',
  'product.milk_changed': 'Changed the milk figure of',
  'farmer.created': 'Added',
  'farmer.updated': 'Changed',
  'farmer.payment_details_viewed': 'Looked at the payment details of',
  'farmer.payment_details_changed': 'Changed the payment details of',
  'farmer.document_added': 'Added a document to',
  'farmer.document_checked': 'Marked a document as checked for',
  'farmer.document_unchecked': 'Marked a document as not checked for',
  'farmer.document_removed': 'Deleted a document of',
  'farmer.rate_set': 'Set a rate for',
  'farmer.rate_removed': 'Deleted a rate of',
  'milk.corrected': 'Corrected collection',
  'milk.accepted': 'Accepted collection',
  'milk.held': 'Held collection',
  'milk.rejected': 'Rejected collection',
  'milk.settings_updated': 'Changed',
  'settlement.created': 'Prepared settlement',
  'settlement.deleted': 'Deleted draft settlement',
  'settlement.adjusted': 'Added a correction to settlement',
  'settlement.adjustment_removed': 'Removed a correction from settlement',
  'settlement.approved': 'Approved settlement',
  'settlement.paid': 'Marked as paid settlement',
  'quality.test_created': 'Added quality test',
  'quality.test_updated': 'Changed quality test',
  'quality.rule_set': 'Set processing rules for',
  'quality.result_added': 'Recorded a test of',
  'processor.created': 'Added processor',
  'processor.updated': 'Changed processor',
  'batch.corrected': 'Corrected batch',
  'packs.corrected': 'Corrected packs',
  'packs.released': 'Released packs',
  'packs.held': 'Held packs',
  'packs.rejected': 'Rejected packs',
  'packs.recalled': 'Recalled packs',
  'packs.linked': 'Put into orders: packs',
  'packs.unlinked': 'Took out of orders: packs',
  'packs.moved': 'Moved packs',
  'stock.written_off': 'Wrote off stock of',
  'stock.put_back': 'Put back stock of',
  'stock.settings_updated': 'Changed',
  'storage_place.created': 'Added storage place',
  'storage_place.updated': 'Changed storage place',
  'material.created': 'Added material',
  'material.updated': 'Changed material',
  'material.received': 'Received',
  'recipe.set': 'Changed recipe of',
  'recall.started': 'Started recall',
  'recall.message_sent': 'Messaged customers about recall',
  'recall.closed': 'Closed recall',
};
const fieldLabels: Record<string, string> = {
  ...milkFieldLabels,
  ...batchFieldLabels,
  output: 'Produced (ml, g or pieces)',
  packStatus: 'Status',
  role: 'Role',
  active: 'Active',
  twoFactorEnabled: '2FA',
  name: 'Name',
  description: 'Description',
  ingredients: 'Ingredients',
  storage: 'Storage',
  shelfLife: 'Shelf life',
  sortOrder: 'Order',
  categoryId: 'Category ID',
  unit: 'Unit',
  status: 'Status',
  dailyLimit: 'Daily limit',
  limit: 'Limit',
  alt: 'Photo description',
  size: 'Size',
  sku: 'SKU',
  pricePaise: 'Price',
  startsAt: 'Starts',
  pincodes: 'Pincodes',
  startMinute: 'From',
  endMinute: 'To',
  weekdays: 'Days',
  capacity: 'Capacity',
  cutoffDaysBefore: 'Cutoff days before',
  cutoffMinute: 'Cutoff time',
  closed: 'Closed',
  bookingWindowDays: 'Days shown',
  orderStatus: 'Status',
  deliveryFeePaise: 'Delivery fee',
  minOrderPaise: 'Smallest order',
  paymentMinutes: 'Minutes to pay',
  maxQuantity: 'Largest quantity',
  amountPaise: 'Amount',
  replacement: 'Replacement order',
  ticketOwner: 'Owner',
  ticketStatus: 'Status',
  reportDays: 'Days to report a problem',
  reopenDays: 'Days to reopen a ticket',
  maxPhotos: 'Photos per ticket',
  maxPhotoMb: 'Largest photo in MB',
  photoRetentionDays: 'Days to keep photos',
  planStatus: 'Status',
  date: 'Date',
  transferPaise: 'By bank transfer',
  minTopUpPaise: 'Smallest amount to add',
  maxTopUpPaise: 'Largest amount to add',
  maxBalancePaise: 'Largest balance',
  lowBalanceDeliveries: 'Low balance message',
  maxMissed: 'Missed deliveries before a pause',
  maxPauseDays: 'Longest pause in days',
  bufferPercent: 'Milk buffer percent',
  milkMlPerMeasure: 'Milk in ml',
  milkMl: 'Milk',
  version: 'Version',
  phone: 'Phone',
  farmName: 'Farm name',
  location: 'Location',
  cows: 'Cows',
  buffaloes: 'Buffaloes',
  dailySupplyMl: 'Usual daily supply',
  agreementFrom: 'Agreement from',
  agreementUntil: 'Agreement until',
  type: 'Type',
  startsOn: 'Starts',
  basePaise: 'Price per litre',
  standardFat: 'Standard fat',
  standardSnf: 'Standard SNF',
  fatStepPaise: 'For 0.1 fat',
  snfStepPaise: 'For 0.1 SNF',
  maxTemperature: 'Highest temperature',
  minFat: 'Lowest fat',
  maxFat: 'Highest fat',
  minSnf: 'Lowest SNF',
  maxSnf: 'Highest SNF',
  periodDays: 'Settlement period in days',
  documentWarningDays: 'Days to warn before a document expires',
  from: 'From',
  to: 'To',
  collections: 'Collections',
  totalPaise: 'Total',
  paidOn: 'Paid on',
  reference: 'Reference',
  reason: 'Reason',
};

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  const milkField = showMilkField(key, value);
  if (milkField !== null) return milkField;
  const batchField = showBatchField(key, value);
  if (batchField !== null) return batchField;
  if (key === 'packStatus') return packStatusLabels[value as PackStatus] ?? String(value);
  if (key.endsWith('Paise')) return formatPaise(Number(value));
  if (key === 'milkMl') return formatQuantity(Number(value), 'ML');
  if (key === 'planStatus') {
    return subscriptionStatusLabels[value as SubscriptionStatus] ?? String(value);
  }
  if (key === 'startsAt') return formatInstant(String(value));
  if (key.endsWith('Minute')) return formatMinutes(Number(value));
  if (key === 'weekdays') return (value as number[]).map((day) => weekdayNames[day]).join(', ');
  if (key === 'orderStatus') return orderStatusLabels[value as OrderStatus] ?? String(value);
  if (key === 'ticketStatus') return ticketStatusLabels[value as TicketStatus] ?? String(value);
  if (key === 'status') {
    return (
      productStatusLabels[value as ProductStatus] ??
      collectionStatusLabels[value as CollectionStatus] ??
      String(value)
    );
  }
  if (key === 'type') return documentTypeLabels[value as FarmerDocumentType] ?? String(value);
  if (Array.isArray(value)) return value.join(', ') || 'none';
  const role = staffRoleSchema.safeParse(value);
  if (role.success) return staffRoleLabels[role.data];
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function changesIn({ before, after }: AuditEvent): string[] {
  // Something deleted has only earlier values.
  return Object.entries(after ?? before ?? {})
    .filter(([key, value]) => !after || JSON.stringify(before?.[key]) !== JSON.stringify(value))
    .map(([key, value]) => {
      const label = fieldLabels[key] ?? key;
      return after && before && key in before
        ? `${label}: ${show(key, before[key])} to ${show(key, value)}`
        : `${label}: ${show(key, value)}`;
    });
}

export function AuditPage() {
  const events = useInfiniteQuery({
    queryKey: ['audit'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/audit-events${pageParam && `?cursor=${pageParam}`}`,
        listOf(auditEventSchema),
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  if (events.isPending) return <Loading />;
  if (events.isError)
    return <LoadError error={events.error} onRetry={() => void events.refetch()} />;

  const items = events.data.pages.flatMap((page) => page.items);
  return (
    <>
      <h1 className="text-2xl font-bold">Audit log</h1>
      <p className="mt-2 text-muted-foreground">
        Changes made by staff, newest first. Entries cannot be edited.
      </p>
      {items.length === 0 && <p className="mt-6">Nothing recorded yet.</p>}
      <ol className="mt-6 divide-y divide-border border-y border-border">
        {items.map((event) => (
          <li key={event.id} className="grid gap-x-6 py-3 text-sm sm:grid-cols-[11rem_1fr]">
            <time dateTime={event.occurredAt} className="text-muted-foreground">
              {new Date(event.occurredAt).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </time>
            <div>
              <p>
                <span className="font-medium">{event.actorName ?? 'Server command'}</span>
                {': '}
                {actionLabels[event.action] ?? event.action}{' '}
                {event.entityType === 'customer' || event.entityType === 'farmer' ? (
                  <Link
                    to={`/${event.entityType}s/${event.entityId}`}
                    className="font-semibold text-primary underline"
                  >
                    a {event.entityType}
                  </Link>
                ) : (
                  event.entityLabel
                )}
              </p>
              {changesIn(event).map((change) => (
                <p key={change} className="text-muted-foreground">
                  {change}
                </p>
              ))}
              {event.reason && <p className="text-muted-foreground">Reason: {event.reason}</p>}
            </div>
          </li>
        ))}
      </ol>
      {events.hasNextPage && (
        <Button
          variant="outline"
          className="mt-5"
          disabled={events.isFetchingNextPage}
          onClick={() => void events.fetchNextPage()}
        >
          Show older
        </Button>
      )}
    </>
  );
}
