ALTER TABLE "player_absences" ADD COLUMN "final_collection_done" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "next_collection_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "next_tariff_at" timestamp with time zone;--> statement-breakpoint
-- What cannot be read from the world is taken over from the events that were waiting.
UPDATE "worlds" w SET
  "next_collection_at" = (SELECT min(e."due_game_time") FROM "scheduled_events" e
    WHERE e."world_id" = w."id" AND e."status" = 'pending' AND e."event_type" = 'AUTO_COLLECTION'),
  "next_tariff_at" = (SELECT min(e."due_real_time") FROM "scheduled_events" e
    WHERE e."world_id" = w."id" AND e."status" = 'pending' AND e."event_type" = 'SERVER_TARIFF');--> statement-breakpoint
UPDATE "player_absences" a SET "final_collection_done" = true
WHERE NOT EXISTS (SELECT 1 FROM "scheduled_events" e
  WHERE e."world_id" = a."world_id" AND e."status" = 'pending'
  AND e."event_type" = 'OFFLINE_COLLECTION' AND e."entity_id" = a."player_id"::text);--> statement-breakpoint
DROP TABLE "scheduled_events" CASCADE;--> statement-breakpoint
DROP TYPE "public"."scheduled_event_status";
