ALTER TABLE "buildings" ADD COLUMN "supplied_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "supplied_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "convoys" ADD COLUMN "tolled_by" uuid[] DEFAULT '{}' NOT NULL;