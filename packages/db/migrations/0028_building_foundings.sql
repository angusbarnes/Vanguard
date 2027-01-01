CREATE TABLE "building_foundings" (
	"world_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"building_type" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "building_foundings_world_id_player_id_building_type_pk" PRIMARY KEY("world_id","player_id","building_type"),
	CONSTRAINT "building_foundings_positive" CHECK ("building_foundings"."count" > 0)
);
--> statement-breakpoint
ALTER TABLE "building_foundings" ADD CONSTRAINT "building_foundings_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_foundings" ADD CONSTRAINT "building_foundings_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Worlds from before this table keep what the ledger says they have had.
INSERT INTO "building_foundings" ("world_id", "player_id", "building_type", "count")
SELECT t."world_id", t."actor_player_id", e."asset_definition_id", count(DISTINCT t."id")
FROM "asset_transactions" t
JOIN "asset_journal_entries" e ON e."transaction_id" = t."id"
WHERE t."transaction_type" = 'FOUNDING' AND t."actor_player_id" IS NOT NULL
GROUP BY t."world_id", t."actor_player_id", e."asset_definition_id";
