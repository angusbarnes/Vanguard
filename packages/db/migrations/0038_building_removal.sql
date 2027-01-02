ALTER TABLE "buildings" ADD COLUMN "paid_cost" jsonb;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "dismantled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- A building that was founded for free has nothing to give back.
UPDATE "buildings" SET "paid_cost" = '{}'::jsonb WHERE "id"::text IN (
  SELECT "reference_id"::text FROM "asset_transactions"
  WHERE "transaction_type" = 'FOUNDING' AND "reference_type" = 'building'
);
