CREATE TYPE "public"."battle_status" AS ENUM('active', 'completed');--> statement-breakpoint
CREATE TYPE "public"."battle_participant_status" AS ENUM('fighting', 'retreating', 'retreated', 'destroyed', 'survived');--> statement-breakpoint
CREATE TABLE "battle_participants" (
	"battle_id" uuid NOT NULL,
	"army_id" uuid NOT NULL,
	"owner_player_id" uuid NOT NULL,
	"side" smallint NOT NULL,
	"status" "battle_participant_status" NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	"left_at" timestamp with time zone,
	"initial_units" jsonb NOT NULL,
	"losses" jsonb NOT NULL,
	"wounds" jsonb NOT NULL,
	CONSTRAINT "battle_participants_battle_id_army_id_pk" PRIMARY KEY("battle_id","army_id")
);
--> statement-breakpoint
CREATE TABLE "battle_rounds" (
	"battle_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"resolved_at" timestamp with time zone NOT NULL,
	"losses" jsonb NOT NULL,
	"size_one" integer NOT NULL,
	"size_two" integer NOT NULL,
	CONSTRAINT "battle_rounds_battle_id_round_pk" PRIMARY KEY("battle_id","round")
);
--> statement-breakpoint
CREATE TABLE "battles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"world_id" uuid NOT NULL,
	"status" "battle_status" NOT NULL,
	"location_x" double precision NOT NULL,
	"location_y" double precision NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"next_round_at" timestamp with time zone,
	"round" integer NOT NULL,
	"winner" smallint
);
--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "battle_id" uuid;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "engageable_from" timestamp with time zone DEFAULT 'epoch' NOT NULL;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "pursuit_target_army_id" uuid;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "join_battle_id" uuid;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "join_side" smallint;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "victory_battle_id" uuid;--> statement-breakpoint
ALTER TABLE "battle_participants" ADD CONSTRAINT "battle_participants_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battle_participants" ADD CONSTRAINT "battle_participants_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battle_rounds" ADD CONSTRAINT "battle_rounds_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battles" ADD CONSTRAINT "battles_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "battle_participants_owner_idx" ON "battle_participants" USING btree ("owner_player_id");--> statement-breakpoint
CREATE INDEX "battles_world_status_idx" ON "battles" USING btree ("world_id","status");--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_join_battle_id_battles_id_fk" FOREIGN KEY ("join_battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "armies" ADD CONSTRAINT "armies_victory_battle_id_battles_id_fk" FOREIGN KEY ("victory_battle_id") REFERENCES "public"."battles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Armies that exist already meet each other from now on (game time), not in the past.
UPDATE "armies" a SET "engageable_from" = c."anchor_game_time" + CASE WHEN c."paused" THEN interval '0' ELSE (now() - c."anchor_real_time") * c."speed_multiplier" END FROM "game_clocks" c WHERE c."world_id" = a."world_id";
