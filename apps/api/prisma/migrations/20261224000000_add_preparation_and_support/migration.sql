-- CreateEnum
CREATE TYPE "ticket_type" AS ENUM ('MISSING_ITEM', 'DAMAGED', 'QUALITY', 'NOT_DELIVERED', 'PAYMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "ticket_status" AS ENUM ('OPEN', 'IN_PROGRESS', 'SOLVED');

-- CreateEnum
CREATE TYPE "refund_request_status" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "order_status" ADD VALUE 'PREPARING';
ALTER TYPE "order_status" ADD VALUE 'PACKED';
ALTER TYPE "order_status" ADD VALUE 'DELIVERED';

-- DropIndex
DROP INDEX "ledger_entry_order_id_type_key";

-- DropIndex
DROP INDEX "refund_payment_id_key";

-- AlterTable
ALTER TABLE "customer_order" ADD COLUMN     "replacement_for_id" TEXT;

-- AlterTable
ALTER TABLE "ledger_entry" ADD COLUMN     "refund_id" TEXT;

-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "ticket_id" TEXT;

-- AlterTable
ALTER TABLE "refund" ADD COLUMN     "completed_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "ticket" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "type" "ticket_type" NOT NULL,
    "urgent" BOOLEAN NOT NULL,
    "status" "ticket_status" NOT NULL DEFAULT 'OPEN',
    "owner_id" TEXT,
    "result" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "solved_at" TIMESTAMPTZ(3),

    CONSTRAINT "ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_message" (
    "id" BIGSERIAL NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "staff_id" TEXT,
    "is_note" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ticket_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_photo" (
    "id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ticket_photo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refund_request" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "ticket_id" TEXT,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "refund_request_status" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" TEXT NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decision_reason" TEXT,
    "refund_id" TEXT,

    CONSTRAINT "refund_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ticket_number_key" ON "ticket"("number");

-- CreateIndex
CREATE INDEX "ticket_order_id_idx" ON "ticket"("order_id");

-- CreateIndex
CREATE INDEX "ticket_customer_id_created_at_idx" ON "ticket"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "ticket_status_urgent_created_at_idx" ON "ticket"("status", "urgent", "created_at");

-- CreateIndex
CREATE INDEX "ticket_message_ticket_id_idx" ON "ticket_message"("ticket_id");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_photo_file_key_key" ON "ticket_photo"("file_key");

-- CreateIndex
CREATE INDEX "ticket_photo_ticket_id_idx" ON "ticket_photo"("ticket_id");

-- CreateIndex
CREATE UNIQUE INDEX "refund_request_refund_id_key" ON "refund_request"("refund_id");

-- CreateIndex
CREATE INDEX "refund_request_order_id_idx" ON "refund_request"("order_id");

-- CreateIndex
CREATE INDEX "refund_request_status_requested_at_idx" ON "refund_request"("status", "requested_at");

-- CreateIndex
CREATE INDEX "customer_order_replacement_for_id_idx" ON "customer_order"("replacement_for_id");

-- CreateIndex
CREATE INDEX "ledger_entry_order_id_idx" ON "ledger_entry"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_refund_id_type_key" ON "ledger_entry"("refund_id", "type");

-- CreateIndex
CREATE INDEX "payment_paid_at_idx" ON "payment"("paid_at");

-- CreateIndex
CREATE INDEX "refund_payment_id_idx" ON "refund"("payment_id");

-- CreateIndex
CREATE INDEX "refund_completed_at_idx" ON "refund"("completed_at");

-- AddForeignKey
ALTER TABLE "customer_order" ADD CONSTRAINT "customer_order_replacement_for_id_fkey" FOREIGN KEY ("replacement_for_id") REFERENCES "customer_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "customer_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_message" ADD CONSTRAINT "ticket_message_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_message" ADD CONSTRAINT "ticket_message_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_photo" ADD CONSTRAINT "ticket_photo_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "customer_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Refunds completed before this column existed take the time from the order history.
UPDATE "refund" SET "completed_at" = (
  SELECT max(e."at") FROM "order_event" e JOIN "payment" p ON p."order_id" = e."order_id"
  WHERE p."id" = "refund"."payment_id" AND e."type" = 'REFUND_COMPLETED'
) WHERE "status" = 'COMPLETED';

-- Rules the database enforces whatever the code does.
CREATE UNIQUE INDEX "ledger_entry_one_payment" ON "ledger_entry"("order_id", "type") WHERE "type" IN ('PAYMENT', 'ORDER');
CREATE UNIQUE INDEX "ticket_one_unsolved" ON "ticket"("order_id") WHERE "status" <> 'SOLVED';
CREATE UNIQUE INDEX "refund_request_one_waiting" ON "refund_request"("order_id") WHERE "status" = 'PENDING';
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_valid" CHECK (
  "amount_paise" > 0
  AND ("status" = 'APPROVED') = ("refund_id" IS NOT NULL)
  AND ("status" = 'PENDING') = ("decided_at" IS NULL)
);
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_solved" CHECK (("status" = 'SOLVED') = ("solved_at" IS NOT NULL));
-- Items in a free replacement cost nothing.
ALTER TABLE "order_item" DROP CONSTRAINT "order_item_positive";
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_positive" CHECK (
  "quantity" > 0 AND "size" > 0 AND "price_paise" >= 0
);

-- Locks the payment first, so refunds made at the same moment are counted one after the other.
CREATE FUNCTION "keep_refunds_within_payment"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  paid integer;
  refunded bigint;
BEGIN
  SELECT "amount_paise" INTO paid FROM "payment" WHERE "id" = NEW."payment_id" FOR UPDATE;
  SELECT coalesce(sum("amount_paise"), 0) INTO refunded
    FROM "refund" WHERE "payment_id" = NEW."payment_id" AND "id" <> NEW."id";
  IF refunded + NEW."amount_paise" > paid THEN
    RAISE EXCEPTION 'refunds would exceed the payment';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "refund_within_payment"
  BEFORE INSERT OR UPDATE OF "amount_paise", "payment_id" ON "refund"
  FOR EACH ROW EXECUTE FUNCTION "keep_refunds_within_payment"();
