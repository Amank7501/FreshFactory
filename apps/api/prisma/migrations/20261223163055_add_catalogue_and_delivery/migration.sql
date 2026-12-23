-- CreateEnum
CREATE TYPE "product_status" AS ENUM ('DRAFT', 'PUBLISHED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "product_unit" AS ENUM ('ML', 'G', 'PIECE');

-- CreateTable
CREATE TABLE "category" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product" (
    "id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "ingredients" TEXT NOT NULL,
    "storage" TEXT NOT NULL,
    "shelf_life" TEXT NOT NULL,
    "unit" "product_unit" NOT NULL,
    "status" "product_status" NOT NULL DEFAULT 'DRAFT',
    "daily_limit" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variant" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sku" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "product_variant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "variant_price" (
    "id" TEXT NOT NULL,
    "variant_id" TEXT NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "variant_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_daily_limit" (
    "product_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "limit" INTEGER NOT NULL,

    CONSTRAINT "product_daily_limit_pkey" PRIMARY KEY ("product_id","date")
);

-- CreateTable
CREATE TABLE "product_image" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "alt" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_image_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_zone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "delivery_zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "zone_pincode" (
    "pincode" TEXT NOT NULL,
    "zone_id" TEXT NOT NULL,

    CONSTRAINT "zone_pincode_pkey" PRIMARY KEY ("pincode")
);

-- CreateTable
CREATE TABLE "delivery_slot" (
    "id" TEXT NOT NULL,
    "zone_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_minute" INTEGER NOT NULL,
    "end_minute" INTEGER NOT NULL,
    "weekdays" INTEGER[],
    "capacity" INTEGER NOT NULL,
    "cutoff_days_before" INTEGER NOT NULL,
    "cutoff_minute" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "delivery_slot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slot_exception" (
    "slot_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "closed" BOOLEAN NOT NULL,
    "capacity" INTEGER,

    CONSTRAINT "slot_exception_pkey" PRIMARY KEY ("slot_id","date")
);

-- CreateIndex
CREATE UNIQUE INDEX "category_name_key" ON "category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "product_slug_key" ON "product"("slug");

-- CreateIndex
CREATE INDEX "product_category_id_idx" ON "product"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_variant_sku_key" ON "product_variant"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "product_variant_product_id_size_key" ON "product_variant"("product_id", "size");

-- CreateIndex
CREATE UNIQUE INDEX "variant_price_variant_id_starts_at_key" ON "variant_price"("variant_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "product_image_file_key_key" ON "product_image"("file_key");

-- CreateIndex
CREATE INDEX "product_image_product_id_idx" ON "product_image"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_zone_name_key" ON "delivery_zone"("name");

-- CreateIndex
CREATE INDEX "zone_pincode_zone_id_idx" ON "zone_pincode"("zone_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_slot_zone_id_name_key" ON "delivery_slot"("zone_id", "name");

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variant" ADD CONSTRAINT "product_variant_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "variant_price" ADD CONSTRAINT "variant_price_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_daily_limit" ADD CONSTRAINT "product_daily_limit_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_image" ADD CONSTRAINT "product_image_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zone_pincode" ADD CONSTRAINT "zone_pincode_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "delivery_zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_slot" ADD CONSTRAINT "delivery_slot_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "delivery_zone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slot_exception" ADD CONSTRAINT "slot_exception_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "delivery_slot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules the database enforces whatever the code does.
ALTER TABLE "product" ADD CONSTRAINT "product_daily_limit_not_negative" CHECK ("daily_limit" >= 0);
ALTER TABLE "product_daily_limit" ADD CONSTRAINT "product_daily_limit_value_not_negative" CHECK ("limit" >= 0);
ALTER TABLE "product_variant" ADD CONSTRAINT "product_variant_size_positive" CHECK ("size" > 0);
ALTER TABLE "variant_price" ADD CONSTRAINT "variant_price_positive" CHECK ("price_paise" > 0);
ALTER TABLE "delivery_slot" ADD CONSTRAINT "delivery_slot_valid" CHECK (
  "start_minute" >= 0 AND "end_minute" > "start_minute" AND "end_minute" < 1440
  AND "capacity" >= 0 AND "cutoff_days_before" >= 1 AND "cutoff_minute" BETWEEN 0 AND 1439
);
ALTER TABLE "slot_exception" ADD CONSTRAINT "slot_exception_valid" CHECK (
  "closed" = ("capacity" IS NULL) AND "capacity" >= 0 IS NOT FALSE
);
