CREATE TYPE "public"."army_status" AS ENUM('active', 'disbanded');--> statement-breakpoint
CREATE TABLE "armies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"owner_player_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"inventory_account_id" uuid NOT NULL,
	"status" "army_status" DEFAULT 'active' NOT NULL,
	"start_x" double precision NOT NULL,
	"start_y" double precision NOT NULL,
	"destination_x" double precision NOT NULL,
	"destination_y" double precision NOT NULL,
	"departure_at" timestamp with time zone NOT NULL,
	"arrival_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "armies_inventory_account_id_unique" UNIQUE("inventory_account_id"),
	CONSTRAINT "armies_number_unique" UNIQUE("world_id","owner_player_id","number"),
	CONSTRAINT "armies_arrive_after_departure" CHECK ("armies"."arrival_at" >= "armies"."departure_at")
);
--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_inventory_account_id_asset_accounts_id_fk" FOREIGN KEY ("inventory_account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;