import type { OrderAddress } from '@freshfactory/contracts';
import type { Address } from '../generated/prisma/client.js';

/** An order keeps its own copy, so a later change to the address never alters it. */
export const toOrderAddress = (address: Address): OrderAddress => ({
  recipientName: address.recipientName,
  phone: address.phone,
  line1: address.line1,
  line2: address.line2,
  landmark: address.landmark,
  city: address.city,
  pincode: address.pincode,
  deliveryNotes: address.deliveryNotes,
});
