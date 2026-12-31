ALTER TABLE "trade_offers" ALTER COLUMN "recipient_player_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD COLUMN "goods_from_building_id" uuid;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD COLUMN "goods_to_building_id" uuid;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_goods_from_building_id_buildings_id_fk" FOREIGN KEY ("goods_from_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_goods_to_building_id_buildings_id_fk" FOREIGN KEY ("goods_to_building_id") REFERENCES "public"."buildings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_offers_world_idx" ON "trade_offers" USING btree ("world_id","status");