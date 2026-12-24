-- CreateEnum
CREATE TYPE "stock_change_kind" AS ENUM ('DAMAGED', 'EXPIRED', 'REJECTED', 'SAMPLE', 'LOSS', 'MISSING', 'OTHER', 'PUT_BACK');

-- AlterTable
ALTER TABLE "pack_batch" ADD COLUMN     "place_id" TEXT;

-- CreateTable
CREATE TABLE "storage_place" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "storage_place_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" "product_unit" NOT NULL,
    "warn_below" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_lot" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "material_id" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "supplier_lot" TEXT NOT NULL,
    "received_on" DATE NOT NULL,
    "use_by" DATE,
    "quantity" INTEGER NOT NULL,
    "place_id" TEXT,

    CONSTRAINT "material_lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_line" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "variant_id" TEXT,
    "material_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "recipe_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_material" (
    "batch_id" TEXT NOT NULL,
    "lot_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "batch_material_pkey" PRIMARY KEY ("batch_id","lot_id")
);

-- CreateTable
CREATE TABLE "batch_by_product" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit" "product_unit" NOT NULL,
    "outcome" TEXT NOT NULL,

    CONSTRAINT "batch_by_product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_change" (
    "id" BIGSERIAL NOT NULL,
    "request_key" TEXT NOT NULL,
    "collection_id" TEXT,
    "batch_id" TEXT,
    "pack_batch_id" TEXT,
    "lot_id" TEXT,
    "kind" "stock_change_kind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "storage_place_name_key" ON "storage_place"("name");

-- CreateIndex
CREATE UNIQUE INDEX "material_name_key" ON "material"("name");

-- CreateIndex
CREATE UNIQUE INDEX "material_lot_number_key" ON "material_lot"("number");

-- CreateIndex
CREATE UNIQUE INDEX "material_lot_request_key_key" ON "material_lot"("request_key");

-- CreateIndex
CREATE INDEX "material_lot_material_id_idx" ON "material_lot"("material_id");

-- CreateIndex
CREATE INDEX "recipe_line_product_id_idx" ON "recipe_line"("product_id");

-- CreateIndex
CREATE INDEX "recipe_line_material_id_idx" ON "recipe_line"("material_id");

-- CreateIndex
CREATE INDEX "batch_material_lot_id_idx" ON "batch_material"("lot_id");

-- CreateIndex
CREATE UNIQUE INDEX "batch_by_product_batch_id_position_key" ON "batch_by_product"("batch_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "stock_change_request_key_key" ON "stock_change"("request_key");

-- CreateIndex
CREATE INDEX "stock_change_collection_id_idx" ON "stock_change"("collection_id");

-- CreateIndex
CREATE INDEX "stock_change_batch_id_idx" ON "stock_change"("batch_id");

-- CreateIndex
CREATE INDEX "stock_change_pack_batch_id_idx" ON "stock_change"("pack_batch_id");

-- CreateIndex
CREATE INDEX "stock_change_lot_id_idx" ON "stock_change"("lot_id");

-- CreateIndex
CREATE INDEX "stock_change_at_idx" ON "stock_change"("at");

-- AddForeignKey
ALTER TABLE "pack_batch" ADD CONSTRAINT "pack_batch_place_id_fkey" FOREIGN KEY ("place_id") REFERENCES "storage_place"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_lot" ADD CONSTRAINT "material_lot_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_lot" ADD CONSTRAINT "material_lot_place_id_fkey" FOREIGN KEY ("place_id") REFERENCES "storage_place"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_material" ADD CONSTRAINT "batch_material_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_material" ADD CONSTRAINT "batch_material_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "material_lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_by_product" ADD CONSTRAINT "batch_by_product_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "milk_collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "processing_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_pack_batch_id_fkey" FOREIGN KEY ("pack_batch_id") REFERENCES "pack_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "material_lot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks that the schema file cannot express.
ALTER TABLE "material" ADD CONSTRAINT "material_valid" CHECK ("warn_below" >= 0);
ALTER TABLE "material_lot" ADD CONSTRAINT "material_lot_valid" CHECK (
  "quantity" > 0 AND ("use_by" IS NULL OR "use_by" >= "received_on"));
ALTER TABLE "recipe_line" ADD CONSTRAINT "recipe_line_valid" CHECK ("quantity" > 0);
CREATE UNIQUE INDEX "recipe_line_once" ON "recipe_line"
  ("product_id", coalesce("variant_id", ''), "material_id");
ALTER TABLE "batch_material" ADD CONSTRAINT "batch_material_valid" CHECK ("quantity" > 0);
ALTER TABLE "batch_by_product" ADD CONSTRAINT "batch_by_product_valid" CHECK ("quantity" > 0);
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_valid" CHECK (
  num_nonnulls("collection_id", "batch_id", "pack_batch_id", "lot_id") = 1
  AND "quantity" <> 0 AND ("kind" = 'PUT_BACK') = ("quantity" < 0));

CREATE TRIGGER "stock_change_append_only"
  BEFORE UPDATE OR DELETE OR TRUNCATE ON "stock_change"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_quality_record_change"();

-- What was written off from one collection, batch, pack batch or material lot.
CREATE FUNCTION "stock_removed"(collection text, batch text, pack text, lot text)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum("quantity"), 0)::bigint FROM "stock_change"
    WHERE "collection_id" = collection OR "batch_id" = batch
      OR "pack_batch_id" = pack OR "lot_id" = lot;
$$;

-- Written-off milk and packs cannot be used, and everything is used only once.
CREATE OR REPLACE FUNCTION "check_batch_milk"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  used := used + "stock_removed"(NEW."collection_id", NULL, NULL, NULL);
  IF used + NEW."quantity_ml" > collected THEN
    RAISE EXCEPTION 'more milk is used than was collected';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION "check_pack_batch"() RETURNS trigger LANGUAGE plpgsql AS $$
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
    linked := linked + "stock_removed"(NULL, NULL, NEW."id", NULL);
    IF linked > NEW."packs" THEN
      RAISE EXCEPTION 'more packs are linked to orders than were made';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION "check_order_item_pack"() RETURNS trigger LANGUAGE plpgsql AS $$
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
  used := used + "stock_removed"(NULL, NULL, NEW."pack_batch_id", NULL);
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

CREATE FUNCTION "check_batch_material"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  received integer;
  used bigint;
BEGIN
  SELECT "quantity" INTO received FROM "material_lot" WHERE "id" = NEW."lot_id" FOR UPDATE;
  SELECT coalesce(sum("quantity"), 0) INTO used FROM "batch_material"
    WHERE "lot_id" = NEW."lot_id" AND "batch_id" <> NEW."batch_id";
  IF used + NEW."quantity" + "stock_removed"(NULL, NULL, NULL, NEW."lot_id") > received THEN
    RAISE EXCEPTION 'more material is used than was received';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "batch_material_check" BEFORE INSERT OR UPDATE ON "batch_material"
  FOR EACH ROW EXECUTE FUNCTION "check_batch_material"();

CREATE FUNCTION "check_stock_change"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total bigint;
  used bigint;
  removed bigint;
BEGIN
  IF NEW."collection_id" IS NOT NULL THEN
    SELECT "quantity_ml" INTO total FROM "milk_collection"
      WHERE "id" = NEW."collection_id" FOR UPDATE;
    SELECT coalesce(sum("quantity_ml"), 0) INTO used FROM "processing_batch_milk"
      WHERE "collection_id" = NEW."collection_id";
  ELSIF NEW."batch_id" IS NOT NULL THEN
    SELECT "output" INTO total FROM "processing_batch" WHERE "id" = NEW."batch_id" FOR UPDATE;
    SELECT coalesce(sum(p."packs"::bigint * v."size"), 0) INTO used FROM "pack_batch" p
      JOIN "product_variant" v ON v."id" = p."variant_id" WHERE p."batch_id" = NEW."batch_id";
  ELSIF NEW."pack_batch_id" IS NOT NULL THEN
    SELECT "packs" INTO total FROM "pack_batch" WHERE "id" = NEW."pack_batch_id" FOR UPDATE;
    SELECT coalesce(sum(l."quantity"), 0) INTO used FROM "order_item_pack" l
      JOIN "order_item" i ON i."id" = l."order_item_id"
      JOIN "customer_order" o ON o."id" = i."order_id"
      WHERE l."pack_batch_id" = NEW."pack_batch_id" AND o."status" <> 'CANCELLED';
  ELSE
    SELECT "quantity" INTO total FROM "material_lot" WHERE "id" = NEW."lot_id" FOR UPDATE;
    SELECT coalesce(sum("quantity"), 0) INTO used FROM "batch_material"
      WHERE "lot_id" = NEW."lot_id";
  END IF;
  removed := NEW."quantity" + "stock_removed"(
    NEW."collection_id", NEW."batch_id", NEW."pack_batch_id", NEW."lot_id");
  IF removed < 0 THEN
    RAISE EXCEPTION 'more is put back than was written off';
  END IF;
  -- Putting something back is always allowed, because it can only improve the count.
  IF NEW."quantity" > 0 AND used + removed > coalesce(total, 0) THEN
    RAISE EXCEPTION 'more is written off than is left';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "stock_change_check" BEFORE INSERT ON "stock_change"
  FOR EACH ROW EXECUTE FUNCTION "check_stock_change"();

-- An order is packed only when every pack in it has a released batch.
CREATE FUNCTION "check_packed_order"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "order_item" i WHERE i."order_id" = NEW."id" AND i."quantity" <> (
      SELECT coalesce(sum(l."quantity"), 0) FROM "order_item_pack" l
        JOIN "pack_batch" p ON p."id" = l."pack_batch_id"
        WHERE l."order_item_id" = i."id" AND p."status" = 'RELEASED'
    )
  ) THEN
    RAISE EXCEPTION 'a packed order needs released packs';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "customer_order_packed" BEFORE UPDATE OF "status" ON "customer_order"
  FOR EACH ROW WHEN (OLD."status" = 'PREPARING' AND NEW."status" = 'PACKED')
  EXECUTE FUNCTION "check_packed_order"();
