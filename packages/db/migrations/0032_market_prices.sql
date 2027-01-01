CREATE TABLE "market_price_history" (
	"world_id" uuid NOT NULL,
	"asset_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"price" double precision NOT NULL,
	CONSTRAINT "market_price_history_world_id_asset_id_at_pk" PRIMARY KEY("world_id","asset_id","at")
);
--> statement-breakpoint
CREATE TABLE "market_prices" (
	"world_id" uuid NOT NULL,
	"asset_id" text NOT NULL,
	"drift" double precision DEFAULT 0 NOT NULL,
	"trend" double precision DEFAULT 0 NOT NULL,
	"pressure" double precision DEFAULT 0 NOT NULL,
	"spread" double precision,
	"target" double precision,
	"stepped_at" timestamp with time zone,
	CONSTRAINT "market_prices_world_id_asset_id_pk" PRIMARY KEY("world_id","asset_id")
);
--> statement-breakpoint
ALTER TABLE "market_price_history" ADD CONSTRAINT "market_price_history_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_price_history" ADD CONSTRAINT "market_price_history_asset_id_asset_definitions_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_prices" ADD CONSTRAINT "market_prices_asset_id_asset_definitions_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;