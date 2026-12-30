CREATE TYPE "public"."building_order" AS ENUM('station', 'attack');--> statement-breakpoint
ALTER TYPE "public"."job_status" ADD VALUE 'lost';--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "military_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "damaged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "destroyed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "destroyed_by_player_id" uuid;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "defensive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "player_research" ADD COLUMN "banked_progress" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "player_research" ADD COLUMN "counted_from" timestamp with time zone;--> statement-breakpoint
-- Until now, all progress has counted from the start of the project.
UPDATE "player_research" SET "counted_from" = "started_at";--> statement-breakpoint
ALTER TABLE "player_research" ALTER COLUMN "counted_from" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "target_building_id" uuid;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "target_order" "building_order";--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "next_strike_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_destroyed_by_player_id_players_id_fk" FOREIGN KEY ("destroyed_by_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_target_building_id_buildings_id_fk" FOREIGN KEY ("target_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_destroyed_has_time" CHECK (("buildings"."status" = 'destroyed') = ("buildings"."destroyed_at" is not null));--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_standing_has_health" CHECK (("buildings"."status" = 'destroyed') = ("buildings"."health" <= 0));--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_target_has_order" CHECK (("armies"."target_building_id" is null) = ("armies"."target_order" is null));