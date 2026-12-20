CREATE TABLE "tile_resource_deposits" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tile_resource_deposits_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tile_id" bigint NOT NULL,
	"resource_id" text NOT NULL,
	"abundance_grade_id" text NOT NULL,
	"remaining_quantity" bigint,
	CONSTRAINT "tile_resource_deposits_tile_resource_unique" UNIQUE("tile_id","resource_id")
);
--> statement-breakpoint
CREATE TABLE "world_tiles" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "world_tiles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"world_id" uuid NOT NULL,
	"x" integer NOT NULL,
	"y" integer NOT NULL,
	"terrain_id" text NOT NULL,
	CONSTRAINT "world_tiles_world_xy_unique" UNIQUE("world_id","x","y"),
	CONSTRAINT "world_tiles_xy_non_negative" CHECK ("world_tiles"."x" >= 0 and "world_tiles"."y" >= 0)
);
--> statement-breakpoint
CREATE TABLE "worlds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "worlds_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "tile_resource_deposits" ADD CONSTRAINT "tile_resource_deposits_tile_id_world_tiles_id_fk" FOREIGN KEY ("tile_id") REFERENCES "public"."world_tiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "world_tiles" ADD CONSTRAINT "world_tiles_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tile_resource_deposits_tile_id_idx" ON "tile_resource_deposits" USING btree ("tile_id");