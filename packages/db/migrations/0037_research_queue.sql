ALTER TYPE "public"."research_status" ADD VALUE 'queued';--> statement-breakpoint
ALTER TABLE "player_research" ADD COLUMN "queue_position" integer;