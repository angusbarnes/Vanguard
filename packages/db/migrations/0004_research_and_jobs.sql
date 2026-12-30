CREATE TYPE "public"."research_status" AS ENUM('in_progress', 'completed');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('in_progress', 'completed');--> statement-breakpoint
CREATE TABLE "player_research" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"research_id" text NOT NULL,
	"status" "research_status" DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "player_research_once" UNIQUE("world_id","player_id","research_id"),
	CONSTRAINT "player_research_completed_has_time" CHECK (("player_research"."status" = 'completed') = ("player_research"."completed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "production_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"building_id" uuid NOT NULL,
	"recipe_id" text NOT NULL,
	"quantity" integer NOT NULL,
	"outputs" jsonb NOT NULL,
	"status" "job_status" DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completes_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_jobs_quantity_positive" CHECK ("production_jobs"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "player_research" ADD CONSTRAINT "player_research_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_research" ADD CONSTRAINT "player_research_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_jobs" ADD CONSTRAINT "production_jobs_building_id_buildings_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."buildings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "player_research_one_in_progress" ON "player_research" USING btree ("world_id","player_id") WHERE "player_research"."status" = 'in_progress';--> statement-breakpoint
CREATE UNIQUE INDEX "production_jobs_one_in_progress" ON "production_jobs" USING btree ("building_id") WHERE "production_jobs"."status" = 'in_progress';--> statement-breakpoint
CREATE INDEX "production_jobs_building_idx" ON "production_jobs" USING btree ("building_id");