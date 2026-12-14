-- Optional boundary dimensions for matching.
--
-- The matching engine needs the bore, the outer diameter and the width on both
-- records before it can classify a candidate as T1, T2 or T3. The original
-- schema stored none of them, so every real candidate stayed at T4.
--
-- These columns are nullable and additive. NULL means "not recorded". No
-- existing row is changed and no value is guessed.

ALTER TABLE "InventoryItem"
  ADD COLUMN "boreMm" INTEGER,
  ADD COLUMN "outerDiameterMm" INTEGER,
  ADD COLUMN "widthMm" INTEGER;

ALTER TABLE "SpareRequest"
  ADD COLUMN "boreMm" INTEGER,
  ADD COLUMN "outerDiameterMm" INTEGER,
  ADD COLUMN "widthMm" INTEGER;

ALTER TABLE "InventoryItem"
  ADD CONSTRAINT "InventoryItem_boreMm_positive"
    CHECK ("boreMm" IS NULL OR "boreMm" > 0),
  ADD CONSTRAINT "InventoryItem_outerDiameterMm_positive"
    CHECK ("outerDiameterMm" IS NULL OR "outerDiameterMm" > 0),
  ADD CONSTRAINT "InventoryItem_widthMm_positive"
    CHECK ("widthMm" IS NULL OR "widthMm" > 0);

ALTER TABLE "SpareRequest"
  ADD CONSTRAINT "SpareRequest_boreMm_positive"
    CHECK ("boreMm" IS NULL OR "boreMm" > 0),
  ADD CONSTRAINT "SpareRequest_outerDiameterMm_positive"
    CHECK ("outerDiameterMm" IS NULL OR "outerDiameterMm" > 0),
  ADD CONSTRAINT "SpareRequest_widthMm_positive"
    CHECK ("widthMm" IS NULL OR "widthMm" > 0);
