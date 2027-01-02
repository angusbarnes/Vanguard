ALTER TYPE "public"."schedule_outcome" ADD VALUE 'no_way';--> statement-breakpoint
ALTER TABLE "convoys" ADD COLUMN "from_building_id" uuid;