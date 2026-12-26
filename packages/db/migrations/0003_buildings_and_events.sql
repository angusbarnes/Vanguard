CREATE TYPE "public"."building_status" AS ENUM('under_construction', 'active', 'destroyed');--> statement-breakpoint
CREATE TYPE "public"."scheduled_event_status" AS ENUM('pending', 'processed', 'failed');--> statement-breakpoint
CREATE TABLE "buildings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"building_type" text NOT NULL,
	"asset_instance_id" uuid NOT NULL,
	"owner_player_id" uuid NOT NULL,
	"inventory_account_id" uuid NOT NULL,
	"tile_x" integer NOT NULL,
	"tile_y" integer NOT NULL,
	"deposit_id" bigint,
	"health" integer NOT NULL,
	"status" "building_status" NOT NULL,
	"construction_started_at" timestamp with time zone NOT NULL,
	"construction_completes_at" timestamp with time zone NOT NULL,
	"last_production_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buildings_asset_instance_id_unique" UNIQUE("asset_instance_id"),
	CONSTRAINT "buildings_inventory_account_id_unique" UNIQUE("inventory_account_id"),
	CONSTRAINT "buildings_active_has_production_time" CHECK ("buildings"."status" <> 'active' or "buildings"."last_production_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "scheduled_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "scheduled_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"world_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"due_game_time" timestamp with time zone NOT NULL,
	"status" "scheduled_event_status" DEFAULT 'pending' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"retry_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "scheduled_events_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_asset_instance_id_asset_instances_id_fk" FOREIGN KEY ("asset_instance_id") REFERENCES "public"."asset_instances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_inventory_account_id_asset_accounts_id_fk" FOREIGN KEY ("inventory_account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_deposit_id_tile_resource_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."tile_resource_deposits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_events" ADD CONSTRAINT "scheduled_events_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_tile_unique" ON "buildings" USING btree ("world_id","tile_x","tile_y") WHERE "buildings"."status" <> 'destroyed';--> statement-breakpoint
CREATE UNIQUE INDEX "buildings_deposit_unique" ON "buildings" USING btree ("deposit_id") WHERE "buildings"."status" <> 'destroyed';--> statement-breakpoint
CREATE INDEX "buildings_owner_idx" ON "buildings" USING btree ("owner_player_id");--> statement-breakpoint
CREATE INDEX "buildings_type_idx" ON "buildings" USING btree ("building_type");--> statement-breakpoint
CREATE INDEX "scheduled_events_status_due_idx" ON "scheduled_events" USING btree ("status","due_game_time");--> statement-breakpoint
CREATE INDEX "scheduled_events_entity_idx" ON "scheduled_events" USING btree ("entity_type","entity_id");