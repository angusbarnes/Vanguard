ALTER TABLE "buildings" ADD COLUMN "repair_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "repair_completes_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_repair_has_times" CHECK (("buildings"."repair_started_at" is null) = ("buildings"."repair_completes_at" is null)
        and ("buildings"."repair_completes_at" is null or "buildings"."damaged_at" is not null));