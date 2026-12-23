-- CreateEnum
CREATE TYPE "ledger_account" AS ENUM ('ORDER', 'BALANCE');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('ACTIVE', 'PAUSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "plan_delivery_status" AS ENUM ('PLANNED', 'SKIPPED', 'ORDERED', 'MISSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ledger_type" ADD VALUE 'TOP_UP';
ALTER TYPE "ledger_type" ADD VALUE 'DELIVERY';
ALTER TYPE "ledger_type" ADD VALUE 'DELIVERY_RETURN';
ALTER TYPE "ledger_type" ADD VALUE 'BALANCE_RETURN';
ALTER TYPE "ledger_type" ADD VALUE 'ADJUSTMENT';

-- DropIndex
DROP INDEX "ledger_entry_customer_id_idx";

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "low_balance_told_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "customer_order" ADD COLUMN     "plan_delivery_id" TEXT;

-- AlterTable
ALTER TABLE "ledger_entry" ADD COLUMN     "account" "ledger_account" NOT NULL DEFAULT 'ORDER',
ADD COLUMN     "balance_return_id" TEXT,
ADD COLUMN     "request_key" TEXT,
ADD COLUMN     "top_up_id" TEXT,
ALTER COLUMN "order_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "subscription_id" TEXT,
ALTER COLUMN "order_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "top_up_id" TEXT,
ALTER COLUMN "order_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "milk_ml_per_measure" INTEGER;

-- AlterTable
ALTER TABLE "refund" ADD COLUMN     "balance_return_id" TEXT;

-- AlterTable
ALTER TABLE "refund_request" ADD COLUMN     "to_balance" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "variant_price" ADD COLUMN     "announced_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "subscription" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "status" "subscription_status" NOT NULL DEFAULT 'ACTIVE',
    "variant_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "weekdays" INTEGER[],
    "slot_id" TEXT NOT NULL,
    "address_id" TEXT,
    "start_date" DATE NOT NULL,
    "paused_from" DATE,
    "resume_on" DATE,
    "remind_at" TIMESTAMPTZ(3),
    "planned_until" DATE,
    "missed_in_row" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),

    CONSTRAINT "subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_delivery" (
    "id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "plan_delivery_status" NOT NULL DEFAULT 'PLANNED',
    "quantity" INTEGER NOT NULL,
    "is_own_quantity" BOOLEAN NOT NULL DEFAULT false,
    "slot_id" TEXT NOT NULL,
    "address_id" TEXT,
    "cutoff_at" TIMESTAMPTZ(3) NOT NULL,
    "problem" TEXT,
    "retry_at" TIMESTAMPTZ(3),

    CONSTRAINT "subscription_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "top_up" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "pay_by" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "top_up_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "balance_return" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "transfer_paise" INTEGER NOT NULL DEFAULT 0,
    "transfer_reference" TEXT,
    "reason" TEXT,
    "status" "refund_request_status" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" TEXT,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decision_reason" TEXT,

    CONSTRAINT "balance_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supply_plan" (
    "id" TEXT NOT NULL,
    "slot_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "version" INTEGER NOT NULL,
    "buffer_percent" INTEGER NOT NULL,
    "confirmed_by_id" TEXT NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supply_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supply_plan_line" (
    "plan_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "unit" "product_unit" NOT NULL,
    "amount" INTEGER NOT NULL,
    "milk_ml_per_measure" INTEGER,
    "adjustment_ml" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "milk_ml" INTEGER,

    CONSTRAINT "supply_plan_line_pkey" PRIMARY KEY ("plan_id","product_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_number_key" ON "subscription"("number");

-- CreateIndex
CREATE INDEX "subscription_status_planned_until_idx" ON "subscription"("status", "planned_until");

-- CreateIndex
CREATE INDEX "subscription_variant_id_idx" ON "subscription"("variant_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_customer_id_request_key_key" ON "subscription"("customer_id", "request_key");

-- CreateIndex
CREATE INDEX "subscription_delivery_slot_id_date_idx" ON "subscription_delivery"("slot_id", "date");

-- CreateIndex
CREATE INDEX "subscription_delivery_status_cutoff_at_idx" ON "subscription_delivery"("status", "cutoff_at");

-- CreateIndex
CREATE INDEX "subscription_delivery_retry_at_idx" ON "subscription_delivery"("retry_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_delivery_subscription_id_date_key" ON "subscription_delivery"("subscription_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "top_up_number_key" ON "top_up"("number");

-- CreateIndex
CREATE UNIQUE INDEX "top_up_customer_id_request_key_key" ON "top_up"("customer_id", "request_key");

-- CreateIndex
CREATE INDEX "balance_return_customer_id_idx" ON "balance_return"("customer_id");

-- CreateIndex
CREATE INDEX "balance_return_status_requested_at_idx" ON "balance_return"("status", "requested_at");

-- CreateIndex
CREATE UNIQUE INDEX "supply_plan_slot_id_date_version_key" ON "supply_plan"("slot_id", "date", "version");

-- CreateIndex
CREATE UNIQUE INDEX "customer_order_plan_delivery_id_key" ON "customer_order"("plan_delivery_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_top_up_id_key" ON "ledger_entry"("top_up_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_balance_return_id_key" ON "ledger_entry"("balance_return_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entry_request_key_key" ON "ledger_entry"("request_key");

-- CreateIndex
CREATE INDEX "ledger_entry_customer_id_account_idx" ON "ledger_entry"("customer_id", "account");

-- CreateIndex
CREATE UNIQUE INDEX "payment_top_up_id_key" ON "payment"("top_up_id");

-- AddForeignKey
ALTER TABLE "customer_order" ADD CONSTRAINT "customer_order_plan_delivery_id_fkey" FOREIGN KEY ("plan_delivery_id") REFERENCES "subscription_delivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_top_up_id_fkey" FOREIGN KEY ("top_up_id") REFERENCES "top_up"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund" ADD CONSTRAINT "refund_balance_return_id_fkey" FOREIGN KEY ("balance_return_id") REFERENCES "balance_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_top_up_id_fkey" FOREIGN KEY ("top_up_id") REFERENCES "top_up"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_balance_return_id_fkey" FOREIGN KEY ("balance_return_id") REFERENCES "balance_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "delivery_slot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "address"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_delivery" ADD CONSTRAINT "subscription_delivery_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_delivery" ADD CONSTRAINT "subscription_delivery_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "delivery_slot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_delivery" ADD CONSTRAINT "subscription_delivery_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "address"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balance_return" ADD CONSTRAINT "balance_return_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balance_return" ADD CONSTRAINT "balance_return_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balance_return" ADD CONSTRAINT "balance_return_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supply_plan" ADD CONSTRAINT "supply_plan_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "delivery_slot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supply_plan" ADD CONSTRAINT "supply_plan_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supply_plan_line" ADD CONSTRAINT "supply_plan_line_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "supply_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supply_plan_line" ADD CONSTRAINT "supply_plan_line_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prices from before this feature need no message.
UPDATE "variant_price" SET "announced_at" = now();

-- Rules the database enforces whatever the code does.
ALTER TABLE "payment" ADD CONSTRAINT "payment_for_one_thing" CHECK (
  ("order_id" IS NULL) <> ("top_up_id" IS NULL)
);
ALTER TABLE "top_up" ADD CONSTRAINT "top_up_positive" CHECK ("amount_paise" > 0);
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_valid" CHECK (
  "quantity" > 0 AND cardinality("weekdays") > 0
  AND ("paused_from" IS NULL) = ("resume_on" IS NULL)
  AND ("resume_on" IS NULL OR "resume_on" > "paused_from")
);
ALTER TABLE "subscription_delivery" ADD CONSTRAINT "subscription_delivery_valid" CHECK (
  "quantity" > 0 AND ("status" <> 'MISSED' OR "problem" IS NOT NULL)
);
CREATE UNIQUE INDEX "balance_return_one_waiting" ON "balance_return"("customer_id") WHERE "status" = 'PENDING';
ALTER TABLE "balance_return" ADD CONSTRAINT "balance_return_valid" CHECK (
  "amount_paise" > 0 AND "transfer_paise" BETWEEN 0 AND "amount_paise"
  AND ("status" = 'PENDING') = ("decided_at" IS NULL)
  AND ("status" <> 'APPROVED' OR "transfer_paise" = 0 OR "transfer_reference" IS NOT NULL)
);
ALTER TABLE "refund_request" DROP CONSTRAINT "refund_request_valid";
ALTER TABLE "refund_request" ADD CONSTRAINT "refund_request_valid" CHECK (
  "amount_paise" > 0
  AND ("status" = 'APPROVED') = ("refund_id" IS NOT NULL OR "to_balance")
  AND ("status" = 'PENDING') = ("decided_at" IS NULL)
);
ALTER TABLE "product" ADD CONSTRAINT "product_milk" CHECK ("milk_ml_per_measure" >= 0);

-- A delivery is charged once.
CREATE UNIQUE INDEX "ledger_entry_one_charge" ON "ledger_entry"("order_id")
  WHERE "account" = 'BALANCE' AND "amount_paise" < 0;
ALTER TABLE "ledger_entry" ADD CONSTRAINT "ledger_entry_account" CHECK (
  "account" = 'BALANCE' OR "order_id" IS NOT NULL
);

-- Locks the customer first, so entries made at the same moment are counted one after the other.
CREATE FUNCTION "keep_balance_valid"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total bigint;
BEGIN
  PERFORM 1 FROM "customer" WHERE "id" = NEW."customer_id" FOR UPDATE;
  SELECT coalesce(sum("amount_paise"), 0) INTO total FROM "ledger_entry"
    WHERE "customer_id" = NEW."customer_id" AND "account" = 'BALANCE';
  IF total + NEW."amount_paise" < 0 THEN
    RAISE EXCEPTION 'balance would go below zero';
  END IF;
  IF NEW."order_id" IS NOT NULL AND NEW."amount_paise" > 0 THEN
    SELECT coalesce(sum("amount_paise"), 0) INTO total FROM "ledger_entry"
      WHERE "order_id" = NEW."order_id" AND "account" = 'BALANCE';
    IF total + NEW."amount_paise" > 0 THEN
      RAISE EXCEPTION 'returns would exceed what the delivery cost';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ledger_entry_balance" BEFORE INSERT ON "ledger_entry"
  FOR EACH ROW WHEN (NEW."account" = 'BALANCE') EXECUTE FUNCTION "keep_balance_valid"();
