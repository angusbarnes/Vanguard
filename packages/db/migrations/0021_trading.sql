CREATE TYPE "public"."trade_side" AS ENUM('offer', 'request');--> statement-breakpoint
CREATE TYPE "public"."trade_status" AS ENUM('open', 'accepted', 'declined', 'cancelled', 'expired', 'void');--> statement-breakpoint
CREATE TABLE "trade_offer_lines" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trade_offer_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"trade_offer_id" uuid NOT NULL,
	"side" "trade_side" NOT NULL,
	"asset_definition_id" text NOT NULL,
	"quantity" integer NOT NULL,
	"asset_instance_id" uuid,
	"building_id" uuid
);
--> statement-breakpoint
CREATE TABLE "trade_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"seller_player_id" uuid NOT NULL,
	"recipient_player_id" uuid NOT NULL,
	"status" "trade_status" DEFAULT 'open' NOT NULL,
	"escrow_account_id" uuid NOT NULL,
	"receive_at_building_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_reason" text,
	CONSTRAINT "trade_offers_escrow_account_id_unique" UNIQUE("escrow_account_id")
);
--> statement-breakpoint
ALTER TABLE "trade_offer_lines" ADD CONSTRAINT "trade_offer_lines_trade_offer_id_trade_offers_id_fk" FOREIGN KEY ("trade_offer_id") REFERENCES "public"."trade_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offer_lines" ADD CONSTRAINT "trade_offer_lines_asset_definition_id_asset_definitions_id_fk" FOREIGN KEY ("asset_definition_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offer_lines" ADD CONSTRAINT "trade_offer_lines_asset_instance_id_asset_instances_id_fk" FOREIGN KEY ("asset_instance_id") REFERENCES "public"."asset_instances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offer_lines" ADD CONSTRAINT "trade_offer_lines_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_seller_player_id_players_id_fk" FOREIGN KEY ("seller_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_recipient_player_id_players_id_fk" FOREIGN KEY ("recipient_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_escrow_account_id_asset_accounts_id_fk" FOREIGN KEY ("escrow_account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_receive_at_building_id_buildings_id_fk" FOREIGN KEY ("receive_at_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_offer_lines_offer_idx" ON "trade_offer_lines" USING btree ("trade_offer_id");--> statement-breakpoint
CREATE INDEX "trade_offer_lines_building_idx" ON "trade_offer_lines" USING btree ("building_id");--> statement-breakpoint
CREATE INDEX "trade_offers_seller_idx" ON "trade_offers" USING btree ("seller_player_id","status");--> statement-breakpoint
CREATE INDEX "trade_offers_recipient_idx" ON "trade_offers" USING btree ("recipient_player_id","status");