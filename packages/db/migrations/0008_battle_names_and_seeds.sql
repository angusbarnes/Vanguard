ALTER TABLE "battles" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "battles" ADD COLUMN "seed" bigint;--> statement-breakpoint
-- Battles from before they had names are called after their place.
UPDATE "battles" SET "name" = 'Battle at (' || floor("location_x") || ', ' || floor("location_y") || ')', "seed" = floor(random() * 4294967296)::bigint;--> statement-breakpoint
ALTER TABLE "battles" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "battles" ALTER COLUMN "seed" SET NOT NULL;
