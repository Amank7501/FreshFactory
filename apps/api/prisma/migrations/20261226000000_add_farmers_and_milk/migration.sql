-- CreateEnum
CREATE TYPE "farmer_document_type" AS ENUM ('AGREEMENT', 'LICENCE', 'TEST_REPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "milk_session" AS ENUM ('MORNING', 'EVENING');

-- CreateEnum
CREATE TYPE "collection_status" AS ENUM ('RECORDED', 'ACCEPTED', 'HELD', 'REJECTED');

-- CreateEnum
CREATE TYPE "collection_event_type" AS ENUM ('RECORDED', 'CORRECTED', 'ACCEPTED', 'HELD', 'REJECTED');

-- CreateEnum
CREATE TYPE "settlement_status" AS ENUM ('DRAFT', 'APPROVED', 'PAID');

-- CreateEnum
CREATE TYPE "farmer_entry_type" AS ENUM ('MILK', 'ADJUSTMENT', 'PAYMENT');

-- CreateTable
CREATE TABLE "farmer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "farm_name" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL,
    "cows" INTEGER NOT NULL DEFAULT 0,
    "buffaloes" INTEGER NOT NULL DEFAULT 0,
    "daily_supply_ml" INTEGER,
    "agreement_from" DATE,
    "agreement_until" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "farmer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_payment_detail" (
    "farmer_id" TEXT NOT NULL,
    "encrypted" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "farmer_payment_detail_pkey" PRIMARY KEY ("farmer_id")
);

-- CreateTable
CREATE TABLE "farmer_document" (
    "id" TEXT NOT NULL,
    "farmer_id" TEXT NOT NULL,
    "type" "farmer_document_type" NOT NULL,
    "label" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "is_pdf" BOOLEAN NOT NULL,
    "expires_on" DATE,
    "uploaded_by_id" TEXT NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL,
    "checked_by_id" TEXT,

    CONSTRAINT "farmer_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_rate" (
    "farmer_id" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "base_paise" INTEGER NOT NULL,
    "standard_fat" INTEGER NOT NULL,
    "standard_snf" INTEGER NOT NULL,
    "fat_step_paise" INTEGER NOT NULL,
    "snf_step_paise" INTEGER NOT NULL,

    CONSTRAINT "farmer_rate_pkey" PRIMARY KEY ("farmer_id","starts_on")
);

-- CreateTable
CREATE TABLE "milk_collection" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "farmer_id" TEXT NOT NULL,
    "status" "collection_status" NOT NULL DEFAULT 'RECORDED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "session" "milk_session" NOT NULL,
    "date" DATE NOT NULL,
    "minute" INTEGER NOT NULL,
    "quantity_ml" INTEGER NOT NULL,
    "place" TEXT NOT NULL,
    "container" TEXT NOT NULL DEFAULT '',
    "temperature" INTEGER,
    "fat" INTEGER,
    "snf" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "for_date" DATE NOT NULL,

    CONSTRAINT "milk_collection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milk_collection_event" (
    "id" BIGSERIAL NOT NULL,
    "collection_id" TEXT NOT NULL,
    "type" "collection_event_type" NOT NULL,
    "staff_id" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "milk_collection_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_settlement" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "farmer_id" TEXT NOT NULL,
    "status" "settlement_status" NOT NULL DEFAULT 'DRAFT',
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "total_paise" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "prepared_by_id" TEXT NOT NULL,
    "approved_by_id" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "paid_by_id" TEXT,
    "paid_on" DATE,
    "reference" TEXT,

    CONSTRAINT "farmer_settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement_line" (
    "collection_id" TEXT NOT NULL,
    "settlement_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "session" "milk_session" NOT NULL,
    "quantity_ml" INTEGER NOT NULL,
    "fat" INTEGER NOT NULL,
    "snf" INTEGER NOT NULL,
    "rate_starts_on" DATE NOT NULL,
    "base_paise" INTEGER NOT NULL,
    "standard_fat" INTEGER NOT NULL,
    "standard_snf" INTEGER NOT NULL,
    "fat_step_paise" INTEGER NOT NULL,
    "snf_step_paise" INTEGER NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,

    CONSTRAINT "settlement_line_pkey" PRIMARY KEY ("collection_id")
);

-- CreateTable
CREATE TABLE "settlement_adjustment" (
    "id" TEXT NOT NULL,
    "settlement_id" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "settlement_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_ledger_entry" (
    "id" BIGSERIAL NOT NULL,
    "farmer_id" TEXT NOT NULL,
    "settlement_id" TEXT NOT NULL,
    "type" "farmer_entry_type" NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "farmer_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "farmer_document_file_key_key" ON "farmer_document"("file_key");

-- CreateIndex
CREATE INDEX "farmer_document_farmer_id_idx" ON "farmer_document"("farmer_id");

-- CreateIndex
CREATE INDEX "farmer_document_expires_on_idx" ON "farmer_document"("expires_on");

-- CreateIndex
CREATE UNIQUE INDEX "milk_collection_number_key" ON "milk_collection"("number");

-- CreateIndex
CREATE UNIQUE INDEX "milk_collection_request_key_key" ON "milk_collection"("request_key");

-- CreateIndex
CREATE INDEX "milk_collection_farmer_id_date_idx" ON "milk_collection"("farmer_id", "date");

-- CreateIndex
CREATE INDEX "milk_collection_status_date_idx" ON "milk_collection"("status", "date");

-- CreateIndex
CREATE INDEX "milk_collection_for_date_idx" ON "milk_collection"("for_date");

-- CreateIndex
CREATE INDEX "milk_collection_event_collection_id_idx" ON "milk_collection_event"("collection_id");

-- CreateIndex
CREATE UNIQUE INDEX "farmer_settlement_number_key" ON "farmer_settlement"("number");

-- CreateIndex
CREATE INDEX "farmer_settlement_farmer_id_idx" ON "farmer_settlement"("farmer_id");

-- CreateIndex
CREATE INDEX "farmer_settlement_status_created_at_idx" ON "farmer_settlement"("status", "created_at");

-- CreateIndex
CREATE INDEX "settlement_line_settlement_id_idx" ON "settlement_line"("settlement_id");

-- CreateIndex
CREATE INDEX "settlement_adjustment_settlement_id_idx" ON "settlement_adjustment"("settlement_id");

-- CreateIndex
CREATE INDEX "farmer_ledger_entry_farmer_id_idx" ON "farmer_ledger_entry"("farmer_id");

-- CreateIndex
CREATE UNIQUE INDEX "farmer_ledger_entry_settlement_id_type_key" ON "farmer_ledger_entry"("settlement_id", "type");

-- AddForeignKey
ALTER TABLE "farmer_payment_detail" ADD CONSTRAINT "farmer_payment_detail_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_document" ADD CONSTRAINT "farmer_document_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_document" ADD CONSTRAINT "farmer_document_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_document" ADD CONSTRAINT "farmer_document_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_rate" ADD CONSTRAINT "farmer_rate_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milk_collection" ADD CONSTRAINT "milk_collection_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milk_collection_event" ADD CONSTRAINT "milk_collection_event_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "milk_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milk_collection_event" ADD CONSTRAINT "milk_collection_event_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlement" ADD CONSTRAINT "farmer_settlement_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlement" ADD CONSTRAINT "farmer_settlement_prepared_by_id_fkey" FOREIGN KEY ("prepared_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlement" ADD CONSTRAINT "farmer_settlement_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_settlement" ADD CONSTRAINT "farmer_settlement_paid_by_id_fkey" FOREIGN KEY ("paid_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_line" ADD CONSTRAINT "settlement_line_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "milk_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_line" ADD CONSTRAINT "settlement_line_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "farmer_settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustment" ADD CONSTRAINT "settlement_adjustment_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "farmer_settlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_adjustment" ADD CONSTRAINT "settlement_adjustment_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_ledger_entry" ADD CONSTRAINT "farmer_ledger_entry_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_ledger_entry" ADD CONSTRAINT "farmer_ledger_entry_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "farmer_settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules the database enforces whatever the code does.
ALTER TABLE "farmer" ADD CONSTRAINT "farmer_valid" CHECK (
  "cows" >= 0 AND "buffaloes" >= 0 AND "daily_supply_ml" > 0 AND "agreement_until" >= "agreement_from"
);
ALTER TABLE "farmer_rate" ADD CONSTRAINT "farmer_rate_valid" CHECK (
  "base_paise" >= 0 AND "standard_fat" >= 0 AND "standard_snf" >= 0
  AND "fat_step_paise" >= 0 AND "snf_step_paise" >= 0
);
ALTER TABLE "milk_collection" ADD CONSTRAINT "milk_collection_valid" CHECK (
  "quantity_ml" > 0 AND "minute" BETWEEN 0 AND 1439 AND "for_date" >= "date"
);
ALTER TABLE "milk_collection" ADD CONSTRAINT "milk_collection_accepted" CHECK (
  "status" <> 'ACCEPTED'
  OR ("temperature" IS NOT NULL AND "fat" IS NOT NULL AND "snf" IS NOT NULL)
);
ALTER TABLE "farmer_settlement" ADD CONSTRAINT "farmer_settlement_valid" CHECK (
  "to_date" >= "from_date"
  AND ("status" = 'DRAFT') = ("total_paise" IS NULL)
  AND ("status" = 'DRAFT') = ("approved_at" IS NULL)
  AND ("status" = 'PAID') = ("paid_on" IS NOT NULL)
  AND "total_paise" >= 0
);
CREATE UNIQUE INDEX "farmer_settlement_one_draft" ON "farmer_settlement"("farmer_id") WHERE "status" = 'DRAFT';
ALTER TABLE "settlement_line" ADD CONSTRAINT "settlement_line_valid" CHECK (
  "quantity_ml" > 0 AND "price_paise" >= 0 AND "amount_paise" >= 0
);
ALTER TABLE "farmer_ledger_entry" ADD CONSTRAINT "farmer_ledger_entry_sign" CHECK (
  CASE "type" WHEN 'MILK' THEN "amount_paise" > 0 WHEN 'PAYMENT' THEN "amount_paise" < 0
    ELSE "amount_paise" <> 0 END
);

CREATE FUNCTION "reject_farmer_record_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;
CREATE TRIGGER "milk_collection_event_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "milk_collection_event"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_farmer_record_change"();
CREATE TRIGGER "settlement_line_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "settlement_line"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_farmer_record_change"();
CREATE TRIGGER "farmer_ledger_entry_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "farmer_ledger_entry"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_farmer_record_change"();

-- Only accepted milk of the same farmer is paid for, and then it can no longer change.
CREATE FUNCTION "check_settlement_line"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "milk_collection" c JOIN "farmer_settlement" s ON s."farmer_id" = c."farmer_id"
    WHERE c."id" = NEW."collection_id" AND s."id" = NEW."settlement_id" AND c."status" = 'ACCEPTED'
    FOR UPDATE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'only accepted milk of this farmer can be settled';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "settlement_line_check" BEFORE INSERT ON "settlement_line"
  FOR EACH ROW EXECUTE FUNCTION "check_settlement_line"();
CREATE FUNCTION "keep_settled_milk"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "settlement_line" WHERE "collection_id" = OLD."id") THEN
    RAISE EXCEPTION 'settled milk cannot change';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "milk_collection_settled" BEFORE UPDATE ON "milk_collection"
  FOR EACH ROW EXECUTE FUNCTION "keep_settled_milk"();
