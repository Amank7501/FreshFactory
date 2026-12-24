-- CreateEnum
CREATE TYPE "test_stage" AS ENUM ('MILK', 'BATCH');

-- CreateEnum
CREATE TYPE "test_kind" AS ENUM ('NUMBER', 'PASS_FAIL');

-- CreateEnum
CREATE TYPE "pack_status" AS ENUM ('WAITING', 'RELEASED', 'HELD', 'REJECTED', 'RECALLED');

-- CreateEnum
CREATE TYPE "batch_event_type" AS ENUM ('RECORDED', 'CORRECTED', 'PACKED', 'PACKS_CORRECTED', 'RELEASED', 'HELD', 'REJECTED', 'RECALLED', 'LINKED', 'UNLINKED');

-- CreateEnum
CREATE TYPE "recall_event_type" AS ENUM ('STARTED', 'MESSAGE', 'NOTE', 'COUNTED', 'CLOSED');

-- CreateTable
CREATE TABLE "quality_test" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stage" "test_stage" NOT NULL,
    "kind" "test_kind" NOT NULL,
    "unit" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "min" INTEGER,
    "max" INTEGER,
    "required" BOOLEAN NOT NULL,
    "active" BOOLEAN NOT NULL,
    "product_id" TEXT,

    CONSTRAINT "quality_test_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_result" (
    "id" TEXT NOT NULL,
    "position" BIGSERIAL NOT NULL,
    "request_key" TEXT NOT NULL,
    "test_id" TEXT NOT NULL,
    "collection_id" TEXT,
    "batch_id" TEXT,
    "name" TEXT NOT NULL,
    "kind" "test_kind" NOT NULL,
    "unit" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "min" INTEGER,
    "max" INTEGER,
    "value" INTEGER,
    "passed" BOOLEAN NOT NULL,
    "measured_at" TIMESTAMPTZ(3) NOT NULL,
    "tester" TEXT NOT NULL,
    "recorded_by_id" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "lab" TEXT NOT NULL,
    "report_number" TEXT NOT NULL,
    "file_key" TEXT,
    "reason" TEXT,

    CONSTRAINT "quality_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "licence_number" TEXT NOT NULL,
    "licence_expires_on" DATE NOT NULL,
    "contact_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "processor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "process_rule" (
    "product_id" TEXT NOT NULL,
    "min_heat_temperature" INTEGER NOT NULL,
    "min_hold_seconds" INTEGER NOT NULL,
    "max_cool_temperature" INTEGER NOT NULL,
    "shelf_life_days" INTEGER NOT NULL,

    CONSTRAINT "process_rule_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "processing_batch" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "product_id" TEXT NOT NULL,
    "processor_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "minute" INTEGER NOT NULL,
    "heat_temperature" INTEGER,
    "hold_seconds" INTEGER,
    "cool_temperature" INTEGER,
    "output" INTEGER,
    "notes" TEXT NOT NULL,

    CONSTRAINT "processing_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processing_batch_milk" (
    "batch_id" TEXT NOT NULL,
    "collection_id" TEXT NOT NULL,
    "quantity_ml" INTEGER NOT NULL,

    CONSTRAINT "processing_batch_milk_pkey" PRIMARY KEY ("batch_id","collection_id")
);

-- CreateTable
CREATE TABLE "pack_batch" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "batch_id" TEXT NOT NULL,
    "variant_id" TEXT NOT NULL,
    "packs" INTEGER NOT NULL,
    "packed_on" DATE NOT NULL,
    "use_by" DATE,
    "code" TEXT NOT NULL,
    "packaging_lot" TEXT NOT NULL,
    "status" "pack_status" NOT NULL DEFAULT 'WAITING',

    CONSTRAINT "pack_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_event" (
    "id" BIGSERIAL NOT NULL,
    "batch_id" TEXT NOT NULL,
    "pack_batch_id" TEXT,
    "type" "batch_event_type" NOT NULL,
    "staff_id" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "batch_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_pack" (
    "order_item_id" TEXT NOT NULL,
    "pack_batch_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "order_item_pack_pkey" PRIMARY KEY ("order_item_id","pack_batch_id")
);

-- CreateTable
CREATE TABLE "recall" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "collection_id" TEXT,
    "batch_id" TEXT,
    "pack_batch_id" TEXT,
    "reason" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "started_by_id" TEXT NOT NULL,
    "result" TEXT,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" TEXT,

    CONSTRAINT "recall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recall_pack" (
    "recall_id" TEXT NOT NULL,
    "pack_batch_id" TEXT NOT NULL,
    "kept" INTEGER NOT NULL DEFAULT 0,
    "destroyed" INTEGER NOT NULL DEFAULT 0,
    "lost" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "recall_pack_pkey" PRIMARY KEY ("recall_id","pack_batch_id")
);

-- CreateTable
CREATE TABLE "recall_event" (
    "id" BIGSERIAL NOT NULL,
    "recall_id" TEXT NOT NULL,
    "type" "recall_event_type" NOT NULL,
    "staff_id" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "text" TEXT NOT NULL,
    "request_key" TEXT,

    CONSTRAINT "recall_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quality_result_position_key" ON "quality_result"("position");

-- CreateIndex
CREATE UNIQUE INDEX "quality_result_request_key_key" ON "quality_result"("request_key");

-- CreateIndex
CREATE UNIQUE INDEX "quality_result_file_key_key" ON "quality_result"("file_key");

-- CreateIndex
CREATE INDEX "quality_result_collection_id_idx" ON "quality_result"("collection_id");

-- CreateIndex
CREATE INDEX "quality_result_batch_id_idx" ON "quality_result"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "processing_batch_number_key" ON "processing_batch"("number");

-- CreateIndex
CREATE UNIQUE INDEX "processing_batch_request_key_key" ON "processing_batch"("request_key");

-- CreateIndex
CREATE INDEX "processing_batch_date_idx" ON "processing_batch"("date");

-- CreateIndex
CREATE INDEX "processing_batch_product_id_idx" ON "processing_batch"("product_id");

-- CreateIndex
CREATE INDEX "processing_batch_processor_id_idx" ON "processing_batch"("processor_id");

-- CreateIndex
CREATE INDEX "processing_batch_milk_collection_id_idx" ON "processing_batch_milk"("collection_id");

-- CreateIndex
CREATE UNIQUE INDEX "pack_batch_number_key" ON "pack_batch"("number");

-- CreateIndex
CREATE UNIQUE INDEX "pack_batch_request_key_key" ON "pack_batch"("request_key");

-- CreateIndex
CREATE INDEX "pack_batch_batch_id_idx" ON "pack_batch"("batch_id");

-- CreateIndex
CREATE INDEX "pack_batch_variant_id_status_idx" ON "pack_batch"("variant_id", "status");

-- CreateIndex
CREATE INDEX "pack_batch_code_idx" ON "pack_batch"("code");

-- CreateIndex
CREATE INDEX "pack_batch_status_idx" ON "pack_batch"("status");

-- CreateIndex
CREATE INDEX "batch_event_batch_id_idx" ON "batch_event"("batch_id");

-- CreateIndex
CREATE INDEX "batch_event_pack_batch_id_idx" ON "batch_event"("pack_batch_id");

-- CreateIndex
CREATE INDEX "order_item_pack_pack_batch_id_idx" ON "order_item_pack"("pack_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "recall_number_key" ON "recall"("number");

-- CreateIndex
CREATE UNIQUE INDEX "recall_request_key_key" ON "recall"("request_key");

-- CreateIndex
CREATE INDEX "recall_collection_id_idx" ON "recall"("collection_id");

-- CreateIndex
CREATE INDEX "recall_batch_id_idx" ON "recall"("batch_id");

-- CreateIndex
CREATE INDEX "recall_pack_batch_id_idx" ON "recall"("pack_batch_id");

-- CreateIndex
CREATE INDEX "recall_pack_pack_batch_id_idx" ON "recall_pack"("pack_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "recall_event_request_key_key" ON "recall_event"("request_key");

-- CreateIndex
CREATE INDEX "recall_event_recall_id_idx" ON "recall_event"("recall_id");

-- AddForeignKey
ALTER TABLE "quality_test" ADD CONSTRAINT "quality_test_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_result" ADD CONSTRAINT "quality_result_test_id_fkey" FOREIGN KEY ("test_id") REFERENCES "quality_test"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_result" ADD CONSTRAINT "quality_result_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "milk_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_result" ADD CONSTRAINT "quality_result_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_result" ADD CONSTRAINT "quality_result_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process_rule" ADD CONSTRAINT "process_rule_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_batch" ADD CONSTRAINT "processing_batch_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_batch" ADD CONSTRAINT "processing_batch_processor_id_fkey" FOREIGN KEY ("processor_id") REFERENCES "processor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_batch_milk" ADD CONSTRAINT "processing_batch_milk_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "processing_batch_milk" ADD CONSTRAINT "processing_batch_milk_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "milk_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pack_batch" ADD CONSTRAINT "pack_batch_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pack_batch" ADD CONSTRAINT "pack_batch_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_event" ADD CONSTRAINT "batch_event_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_event" ADD CONSTRAINT "batch_event_pack_batch_id_fkey" FOREIGN KEY ("pack_batch_id") REFERENCES "pack_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_event" ADD CONSTRAINT "batch_event_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_pack" ADD CONSTRAINT "order_item_pack_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_pack" ADD CONSTRAINT "order_item_pack_pack_batch_id_fkey" FOREIGN KEY ("pack_batch_id") REFERENCES "pack_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall" ADD CONSTRAINT "recall_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "milk_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall" ADD CONSTRAINT "recall_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall" ADD CONSTRAINT "recall_pack_batch_id_fkey" FOREIGN KEY ("pack_batch_id") REFERENCES "pack_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall" ADD CONSTRAINT "recall_started_by_id_fkey" FOREIGN KEY ("started_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall" ADD CONSTRAINT "recall_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall_pack" ADD CONSTRAINT "recall_pack_recall_id_fkey" FOREIGN KEY ("recall_id") REFERENCES "recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall_pack" ADD CONSTRAINT "recall_pack_pack_batch_id_fkey" FOREIGN KEY ("pack_batch_id") REFERENCES "pack_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall_event" ADD CONSTRAINT "recall_event_recall_id_fkey" FOREIGN KEY ("recall_id") REFERENCES "recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recall_event" ADD CONSTRAINT "recall_event_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules the database enforces whatever the code does.
ALTER TABLE "quality_test" ADD CONSTRAINT "quality_test_valid" CHECK (
  "min" <= "max"
  AND ("kind" = 'NUMBER') = ("min" IS NOT NULL OR "max" IS NOT NULL)
  AND ("stage" = 'BATCH' OR "product_id" IS NULL)
);
ALTER TABLE "quality_result" ADD CONSTRAINT "quality_result_valid" CHECK (
  num_nonnulls("collection_id", "batch_id") = 1 AND ("kind" = 'NUMBER') = ("value" IS NOT NULL)
);
ALTER TABLE "process_rule" ADD CONSTRAINT "process_rule_valid" CHECK (
  "min_heat_temperature" >= 0 AND "min_hold_seconds" > 0
  AND "max_cool_temperature" >= 0 AND "shelf_life_days" > 0
);
ALTER TABLE "processing_batch" ADD CONSTRAINT "processing_batch_valid" CHECK (
  "output" > 0 AND "minute" BETWEEN 0 AND 1439
);
ALTER TABLE "processing_batch_milk" ADD CONSTRAINT "processing_batch_milk_valid" CHECK ("quantity_ml" > 0);
ALTER TABLE "pack_batch" ADD CONSTRAINT "pack_batch_valid" CHECK (
  "packs" > 0 AND "use_by" >= "packed_on" AND ("status" <> 'RELEASED' OR "use_by" IS NOT NULL)
);
ALTER TABLE "order_item_pack" ADD CONSTRAINT "order_item_pack_valid" CHECK ("quantity" > 0);
ALTER TABLE "recall" ADD CONSTRAINT "recall_valid" CHECK (
  num_nonnulls("collection_id", "batch_id", "pack_batch_id") = 1
  AND num_nonnulls("closed_at", "closed_by_id", "result") IN (0, 3)
);
ALTER TABLE "recall_pack" ADD CONSTRAINT "recall_pack_valid" CHECK (
  "kept" >= 0 AND "destroyed" >= 0 AND "lost" >= 0
);

CREATE FUNCTION "reject_quality_record_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;
CREATE TRIGGER "quality_result_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "quality_result"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_quality_record_change"();
CREATE TRIGGER "batch_event_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "batch_event"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_quality_record_change"();
CREATE TRIGGER "recall_event_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "recall_event"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_quality_record_change"();

-- Only accepted milk goes into a batch, and never more than was collected.
CREATE FUNCTION "check_batch_milk"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  collected integer;
  used bigint;
BEGIN
  SELECT "quantity_ml" INTO collected FROM "milk_collection"
    WHERE "id" = NEW."collection_id" AND "status" = 'ACCEPTED' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'only accepted milk can go into a batch';
  END IF;
  SELECT coalesce(sum("quantity_ml"), 0) INTO used FROM "processing_batch_milk"
    WHERE "collection_id" = NEW."collection_id" AND "batch_id" <> NEW."batch_id";
  IF used + NEW."quantity_ml" > collected THEN
    RAISE EXCEPTION 'more milk is used than was collected';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "processing_batch_milk_check" BEFORE INSERT OR UPDATE ON "processing_batch_milk"
  FOR EACH ROW EXECUTE FUNCTION "check_batch_milk"();

-- Packs are released only when every link to milk is to accepted milk. A recall is final.
CREATE FUNCTION "check_pack_batch"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  linked bigint;
BEGIN
  IF OLD."status" = 'RECALLED' AND NEW."status" <> 'RECALLED' THEN
    RAISE EXCEPTION 'recalled packs stay recalled';
  END IF;
  IF NEW."status" = 'RELEASED' AND OLD."status" <> 'RELEASED' AND (
    NOT EXISTS (SELECT 1 FROM "processing_batch_milk" WHERE "batch_id" = NEW."batch_id")
    OR EXISTS (
      SELECT 1 FROM "processing_batch_milk" m JOIN "milk_collection" c ON c."id" = m."collection_id"
      WHERE m."batch_id" = NEW."batch_id" AND c."status" <> 'ACCEPTED'
    )
  ) THEN
    RAISE EXCEPTION 'packs need accepted milk before release';
  END IF;
  IF NEW."packs" < OLD."packs" THEN
    SELECT coalesce(sum(l."quantity"), 0) INTO linked FROM "order_item_pack" l
      JOIN "order_item" i ON i."id" = l."order_item_id"
      JOIN "customer_order" o ON o."id" = i."order_id"
      WHERE l."pack_batch_id" = NEW."id" AND o."status" <> 'CANCELLED';
    IF linked > NEW."packs" THEN
      RAISE EXCEPTION 'more packs are linked to orders than were made';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "pack_batch_check" BEFORE UPDATE ON "pack_batch"
  FOR EACH ROW EXECUTE FUNCTION "check_pack_batch"();
CREATE FUNCTION "check_new_pack_batch"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" <> 'WAITING' THEN
    RAISE EXCEPTION 'new packs wait for release';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "pack_batch_new" BEFORE INSERT ON "pack_batch"
  FOR EACH ROW EXECUTE FUNCTION "check_new_pack_batch"();

-- Only released packs that last until the delivery go into an order, and the same pack only once.
CREATE FUNCTION "check_order_item_pack"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  made integer;
  ordered integer;
  used bigint;
BEGIN
  SELECT p."packs" INTO made FROM "pack_batch" p WHERE p."id" = NEW."pack_batch_id"
    AND p."status" = 'RELEASED' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'only released packs can go into an order';
  END IF;
  SELECT i."quantity" INTO ordered FROM "order_item" i
    JOIN "customer_order" o ON o."id" = i."order_id"
    JOIN "pack_batch" p ON p."id" = NEW."pack_batch_id"
    WHERE i."id" = NEW."order_item_id" AND p."variant_id" = i."variant_id"
      AND o."delivery_date" BETWEEN p."packed_on" AND p."use_by"
    FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'these packs do not fit this order';
  END IF;
  SELECT coalesce(sum(l."quantity"), 0) INTO used FROM "order_item_pack" l
    JOIN "order_item" i ON i."id" = l."order_item_id"
    JOIN "customer_order" o ON o."id" = i."order_id"
    WHERE l."pack_batch_id" = NEW."pack_batch_id" AND l."order_item_id" <> NEW."order_item_id"
      AND o."status" <> 'CANCELLED';
  IF used + NEW."quantity" > made THEN
    RAISE EXCEPTION 'more packs are linked to orders than were made';
  END IF;
  SELECT coalesce(sum("quantity"), 0) INTO used FROM "order_item_pack"
    WHERE "order_item_id" = NEW."order_item_id" AND "pack_batch_id" <> NEW."pack_batch_id";
  IF used + NEW."quantity" > ordered THEN
    RAISE EXCEPTION 'more packs are linked than were ordered';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "order_item_pack_check" BEFORE INSERT OR UPDATE ON "order_item_pack"
  FOR EACH ROW EXECUTE FUNCTION "check_order_item_pack"();
