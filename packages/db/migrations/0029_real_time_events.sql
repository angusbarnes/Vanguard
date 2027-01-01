ALTER TABLE "scheduled_events" ALTER COLUMN "due_game_time" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "scheduled_events" ADD COLUMN "due_real_time" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "scheduled_events_real_due_idx" ON "scheduled_events" USING btree ("status","due_real_time");--> statement-breakpoint
ALTER TABLE "scheduled_events" ADD CONSTRAINT "scheduled_events_one_due_time" CHECK (("scheduled_events"."due_game_time" is null) <> ("scheduled_events"."due_real_time" is null));--> statement-breakpoint
-- What was stored in game time on these two timers starts afresh on the real
-- clock: an open offer gets the whole of its term again, and an absence begins now.
UPDATE "trade_offers" SET "expires_at" = now() + ("expires_at" - "created_at")
WHERE "status" = 'open';--> statement-breakpoint
-- An offer that is closed already has no use for its alarm.
DELETE FROM "scheduled_events" e USING "trade_offers" o
WHERE e."event_type" = 'TRADE_EXPIRY' AND e."status" = 'pending' AND e."entity_id" = o."id"::text
AND o."status" <> 'open';--> statement-breakpoint
UPDATE "scheduled_events" e SET "due_game_time" = NULL, "due_real_time" = o."expires_at"
FROM "trade_offers" o
WHERE e."event_type" = 'TRADE_EXPIRY' AND e."status" = 'pending' AND e."entity_id" = o."id"::text;--> statement-breakpoint
UPDATE "player_absences" SET "since" = now();--> statement-breakpoint
-- Twelve hours was the limit when this was written (offlineCollectionHours).
UPDATE "scheduled_events" SET "due_game_time" = NULL, "due_real_time" = now() + interval '12 hours'
WHERE "event_type" = 'OFFLINE_COLLECTION' AND "status" = 'pending';
