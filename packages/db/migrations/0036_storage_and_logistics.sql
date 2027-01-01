CREATE TYPE "public"."schedule_outcome" AS ENUM('sent', 'on_the_road', 'nothing', 'no_room', 'damaged', 'awaiting_escort');--> statement-breakpoint
CREATE TABLE "convoy_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"owner_player_id" uuid NOT NULL,
	"from_building_id" uuid NOT NULL,
	"to_building_id" uuid NOT NULL,
	"goods" jsonb NOT NULL,
	"interval_minutes" integer NOT NULL,
	"next_departure_at" timestamp with time zone,
	"escort_army_id" uuid,
	"last_outcome" "schedule_outcome",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "convoy_schedules_interval_positive" CHECK ("convoy_schedules"."interval_minutes" > 0)
);
--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "deliver_to_id" uuid;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "draw_from_id" uuid;--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "item_limits" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "escort_convoy_id" uuid;--> statement-breakpoint
ALTER TABLE "convoys" ADD COLUMN "schedule_id" uuid;--> statement-breakpoint
ALTER TABLE "convoy_schedules" ADD CONSTRAINT "convoy_schedules_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoy_schedules" ADD CONSTRAINT "convoy_schedules_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoy_schedules" ADD CONSTRAINT "convoy_schedules_from_building_id_buildings_id_fk" FOREIGN KEY ("from_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoy_schedules" ADD CONSTRAINT "convoy_schedules_to_building_id_buildings_id_fk" FOREIGN KEY ("to_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoy_schedules" ADD CONSTRAINT "convoy_schedules_escort_army_id_armies_id_fk" FOREIGN KEY ("escort_army_id") REFERENCES "public"."armies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "convoy_schedules_owner_idx" ON "convoy_schedules" USING btree ("owner_player_id");--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_deliver_to_id_buildings_id_fk" FOREIGN KEY ("deliver_to_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_draw_from_id_buildings_id_fk" FOREIGN KEY ("draw_from_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_schedule_id_convoy_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."convoy_schedules"("id") ON DELETE set null ON UPDATE no action;