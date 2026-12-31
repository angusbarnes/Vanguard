CREATE TYPE "public"."convoy_kind" AS ENUM('transfer', 'trade', 'plunder');--> statement-breakpoint
CREATE TYPE "public"."convoy_status" AS ENUM('travelling', 'arrived', 'plundered');--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'CONVOY' BEFORE 'SYSTEM';--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'MARKET' BEFORE 'SYSTEM';--> statement-breakpoint
CREATE TABLE "convoys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"owner_player_id" uuid NOT NULL,
	"kind" "convoy_kind" NOT NULL,
	"status" "convoy_status" DEFAULT 'travelling' NOT NULL,
	"inventory_account_id" uuid NOT NULL,
	"to_building_id" uuid NOT NULL,
	"start_x" double precision NOT NULL,
	"start_y" double precision NOT NULL,
	"destination_x" double precision NOT NULL,
	"destination_y" double precision NOT NULL,
	"departure_at" timestamp with time zone NOT NULL,
	"arrival_at" timestamp with time zone NOT NULL,
	"raidable_from" timestamp with time zone NOT NULL,
	"trade_offer_id" uuid,
	"safe_from_player_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "convoys_inventory_account_id_unique" UNIQUE("inventory_account_id")
);
--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "target_convoy_id" uuid;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "raiding" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_inventory_account_id_asset_accounts_id_fk" FOREIGN KEY ("inventory_account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_to_building_id_buildings_id_fk" FOREIGN KEY ("to_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_trade_offer_id_trade_offers_id_fk" FOREIGN KEY ("trade_offer_id") REFERENCES "public"."trade_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "convoys" ADD CONSTRAINT "convoys_safe_from_player_id_players_id_fk" FOREIGN KEY ("safe_from_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "convoys_world_idx" ON "convoys" USING btree ("world_id","status");--> statement-breakpoint
CREATE INDEX "convoys_destination_idx" ON "convoys" USING btree ("to_building_id","status");