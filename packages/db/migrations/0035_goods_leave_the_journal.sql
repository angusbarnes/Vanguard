CREATE TABLE "goods_flows" (
	"world_id" uuid NOT NULL,
	"day" date NOT NULL,
	"owner_id" uuid NOT NULL,
	"transaction_type" text NOT NULL,
	"asset_definition_id" text NOT NULL,
	"gained" bigint DEFAULT 0 NOT NULL,
	"lost" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "goods_flows_pk" PRIMARY KEY("world_id","owner_id","day","transaction_type","asset_definition_id")
);
--> statement-breakpoint
CREATE TABLE "goods_movements" (
	"transaction_id" bigint NOT NULL,
	"player_id" uuid NOT NULL,
	"changes" jsonb NOT NULL,
	CONSTRAINT "goods_movements_player_id_transaction_id_pk" PRIMARY KEY("player_id","transaction_id")
);
--> statement-breakpoint
ALTER TABLE "goods_flows" ADD CONSTRAINT "goods_flows_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_flows" ADD CONSTRAINT "goods_flows_asset_definition_id_asset_definitions_id_fk" FOREIGN KEY ("asset_definition_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_movements" ADD CONSTRAINT "goods_movements_transaction_id_asset_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."asset_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_movements" ADD CONSTRAINT "goods_movements_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goods_movements_transaction_idx" ON "goods_movements" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "asset_transactions_created_idx" ON "asset_transactions" USING btree ("created_at");--> statement-breakpoint
-- From here on by hand: the journal keeps coins, trophies and buildings. What it says
-- about goods and units is added up, and the last month of it kept for players to read.
CREATE TEMP TABLE "holders" ON COMMIT DROP AS
  SELECT a."id" AS "account_id", a."world_id",
    coalesce(a."owner_player_id", b."owner_player_id", r."owner_player_id",
             c."owner_player_id", o."seller_player_id", a."world_id") AS "owner_id",
    a."owner_player_id" AS "player_id"
  FROM "asset_accounts" a
  LEFT JOIN "buildings" b ON b."inventory_account_id" = a."id"
  LEFT JOIN "armies" r ON r."inventory_account_id" = a."id"
  LEFT JOIN "convoys" c ON c."inventory_account_id" = a."id"
  LEFT JOIN "trade_offers" o ON o."escrow_account_id" = a."id"
  WHERE a."account_type" <> 'SYSTEM';--> statement-breakpoint
CREATE TEMP TABLE "goods_entries" ON COMMIT DROP AS
  SELECT e."transaction_id", h."world_id", h."owner_id", h."player_id",
    e."asset_definition_id", sum(e."quantity_delta") AS "delta"
  FROM "asset_journal_entries" e
  JOIN "holders" h ON h."account_id" = e."account_id"
  JOIN "asset_definitions" d ON d."id" = e."asset_definition_id"
  WHERE d."category" <> 'currency' AND e."unique_asset_instance_id" IS NULL
  GROUP BY 1, 2, 3, 4, 5;--> statement-breakpoint
INSERT INTO "goods_flows"
  SELECT net."world_id", (t."created_at" AT TIME ZONE 'UTC')::date, net."owner_id",
    t."transaction_type", net."asset_definition_id",
    sum(greatest(net."delta", 0)), sum(greatest(-net."delta", 0))
  FROM (
    SELECT g."transaction_id", g."world_id", g."owner_id", g."asset_definition_id",
      sum(g."delta") AS "delta"
    FROM "goods_entries" g
    GROUP BY 1, 2, 3, 4
    HAVING sum(g."delta") <> 0
  ) net
  JOIN "asset_transactions" t ON t."id" = net."transaction_id"
  GROUP BY 1, 2, 3, 4, 5;--> statement-breakpoint
INSERT INTO "goods_movements"
  SELECT g."transaction_id", g."player_id", jsonb_object_agg(g."asset_definition_id", g."delta")
  FROM "goods_entries" g
  JOIN "asset_transactions" t ON t."id" = g."transaction_id"
  WHERE g."player_id" IS NOT NULL AND g."delta" <> 0
    AND t."created_at" > now() - interval '30 days'
    AND t."transaction_type" NOT IN
      ('COLLECTION', 'PRODUCTION', 'CONSUMPTION', 'JOB_COMPLETED', 'INCOME', 'SUPPLY')
    AND NOT (t."transaction_type" = 'JOB_STARTED' AND t."actor_player_id" IS NULL)
  GROUP BY 1, 2;--> statement-breakpoint
-- Writing the few rows that stay to empty tables is far quicker than deleting the others.
CREATE TEMP TABLE "kept_entries" ON COMMIT DROP AS
  SELECT e.* FROM "asset_journal_entries" e
  JOIN "asset_definitions" d ON d."id" = e."asset_definition_id"
  WHERE d."category" = 'currency' OR e."unique_asset_instance_id" IS NOT NULL;--> statement-breakpoint
CREATE TEMP TABLE "kept_movements" ON COMMIT DROP AS SELECT * FROM "goods_movements";--> statement-breakpoint
CREATE TEMP TABLE "kept_transactions" ON COMMIT DROP AS
  SELECT t.* FROM "asset_transactions" t
  WHERE t."id" IN (SELECT "transaction_id" FROM "kept_entries"
                   UNION SELECT "transaction_id" FROM "kept_movements");--> statement-breakpoint
TRUNCATE "asset_journal_entries", "goods_movements", "asset_transactions";--> statement-breakpoint
INSERT INTO "asset_transactions" OVERRIDING SYSTEM VALUE
  SELECT * FROM "kept_transactions" ORDER BY "id";--> statement-breakpoint
INSERT INTO "asset_journal_entries" OVERRIDING SYSTEM VALUE
  SELECT * FROM "kept_entries" ORDER BY "id";--> statement-breakpoint
INSERT INTO "goods_movements" SELECT * FROM "kept_movements";--> statement-breakpoint
-- A transaction can go when nothing refers to it any more. Its entries never do.
DROP TRIGGER "asset_transactions_append_only" ON "asset_transactions";--> statement-breakpoint
CREATE TRIGGER "asset_transactions_append_only" BEFORE UPDATE ON "asset_transactions"
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
