CREATE TABLE "game_clock_points" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "game_clock_points_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"world_id" uuid NOT NULL,
	"real_time" timestamp with time zone NOT NULL,
	"game_time" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_clock_points" ADD CONSTRAINT "game_clock_points_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_clock_points_world_idx" ON "game_clock_points" USING btree ("world_id","id");--> statement-breakpoint
-- Worlds that are older than this table: earlier changes of the clock were not
-- written down. But game time began equal to real time, and whenever a player
-- gave a command, the ledger recorded both. One pair per minute is plenty.
INSERT INTO "game_clock_points" ("world_id", "real_time", "game_time")
SELECT "world_id", "real_time", "game_time"
FROM (
	SELECT *, max("game_time") OVER (
		PARTITION BY "world_id" ORDER BY "real_time", "game_time"
		ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
	) AS "reached"
	FROM (
		SELECT w."id" AS "world_id", w."created_at" AS "real_time", w."created_at" AS "game_time"
		FROM "worlds" w JOIN "game_clocks" c ON c."world_id" = w."id"
		WHERE w."created_at" < c."anchor_real_time"
		UNION ALL
		(SELECT DISTINCT ON (t."world_id", date_trunc('minute', t."created_at"))
			t."world_id", t."created_at", t."game_time"
		FROM "asset_transactions" t JOIN "game_clocks" c ON c."world_id" = t."world_id"
		WHERE t."transaction_type" IN ('GRANT', 'CONSTRUCTION', 'FOUNDING', 'JOB_STARTED', 'RESEARCH_STARTED', 'REPAIR')
			AND t."actor_player_id" IS NOT NULL
			AND t."created_at" < c."anchor_real_time" AND t."game_time" <= c."anchor_game_time"
		ORDER BY t."world_id", date_trunc('minute', t."created_at"), t."id")
		UNION ALL
		SELECT "world_id", "anchor_real_time", "anchor_game_time" FROM "game_clocks"
	) AS "known"
) AS "ordered"
WHERE "reached" IS NULL OR "game_time" >= "reached"
ORDER BY "world_id", "real_time", "game_time";
