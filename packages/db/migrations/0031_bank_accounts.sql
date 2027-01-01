-- A value that is added to an existing type cannot be used in the same transaction, and
-- all pending migrations run in one. The accounts below need it, so the type is replaced.
ALTER TABLE "asset_accounts" DROP CONSTRAINT "asset_accounts_owner_matches_type";--> statement-breakpoint
ALTER TYPE "public"."account_type" RENAME TO "account_type_old";--> statement-breakpoint
CREATE TYPE "public"."account_type" AS ENUM('PLAYER', 'BANK', 'BUILDING', 'ARMY', 'ESCROW', 'CONVOY', 'MARKET', 'SYSTEM');--> statement-breakpoint
ALTER TABLE "asset_accounts" ALTER COLUMN "account_type" TYPE "public"."account_type" USING "account_type"::text::"public"."account_type";--> statement-breakpoint
DROP TYPE "public"."account_type_old";--> statement-breakpoint
ALTER TABLE "asset_accounts" ADD CONSTRAINT "asset_accounts_owner_matches_type" CHECK (("asset_accounts"."account_type" = 'PLAYER') = ("asset_accounts"."owner_player_id" is not null)
        and ("asset_accounts"."account_type" = 'SYSTEM') = ("asset_accounts"."system_key" is not null));--> statement-breakpoint
CREATE TABLE "bank_accounts" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"world_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"bank_building_id" uuid,
	"chosen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "trade_offers" ADD COLUMN "money_account_id" uuid;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_account_id_asset_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_bank_building_id_buildings_id_fk" FOREIGN KEY ("bank_building_id") REFERENCES "public"."buildings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_accounts_player_idx" ON "bank_accounts" USING btree ("world_id","player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_one_default" ON "bank_accounts" USING btree ("world_id","player_id") WHERE "bank_accounts"."bank_building_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_one_per_bank" ON "bank_accounts" USING btree ("bank_building_id","player_id") WHERE "bank_accounts"."closed_at" is null;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_money_account_id_asset_accounts_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Coins are money, and not an item that lies in a store. The servers write this too, when they start.
UPDATE "asset_definitions" SET "category" = 'currency' WHERE "id" = 'coins';--> statement-breakpoint
-- Worlds from before the banks: everybody gets an account, and another in each of their
-- banks. The coins move there from the stores, through the ledger: first into the account
-- that nobody can raid, up to its limit, then into the banks, the oldest first. What is
-- left after that stays in the first account, above its limit.
DO $$
DECLARE
  default_limit CONSTANT bigint := 250000;
  bank_limit CONSTANT bigint := 10000000;
  holder record;
  target record;
  opened uuid;
  held bigint;
  remaining bigint;
  portion bigint;
  posting bigint;
BEGIN
  FOR holder IN
    SELECT a."world_id", a."owner_player_id" AS "player_id", a."id" AS "main_id"
    FROM "asset_accounts" a WHERE a."account_type" = 'PLAYER' ORDER BY a."created_at", a."id"
  LOOP
    INSERT INTO "asset_accounts" ("world_id", "account_type") VALUES (holder."world_id", 'BANK') RETURNING "id" INTO opened;
    INSERT INTO "bank_accounts" ("account_id", "world_id", "player_id") VALUES (opened, holder."world_id", holder."player_id");
    FOR target IN
      SELECT b."id" FROM "buildings" b
      WHERE b."world_id" = holder."world_id" AND b."owner_player_id" = holder."player_id"
        AND b."building_type" = 'bank' AND b."status" <> 'destroyed'
      ORDER BY b."construction_completes_at", b."id"
    LOOP
      INSERT INTO "asset_accounts" ("world_id", "account_type") VALUES (holder."world_id", 'BANK') RETURNING "id" INTO opened;
      INSERT INTO "bank_accounts" ("account_id", "world_id", "player_id", "bank_building_id") VALUES (opened, holder."world_id", holder."player_id", target."id");
    END LOOP;

    DROP TABLE IF EXISTS "coin_sources";
    CREATE TEMP TABLE "coin_sources" ON COMMIT DROP AS
      SELECT v."account_id", v."quantity" FROM "asset_balances" v
      WHERE v."asset_definition_id" = 'coins' AND v."quantity" > 0
        AND v."account_id" IN (
          SELECT holder."main_id"
          UNION ALL SELECT b."inventory_account_id" FROM "buildings" b WHERE b."world_id" = holder."world_id" AND b."owner_player_id" = holder."player_id"
          UNION ALL SELECT c."inventory_account_id" FROM "convoys" c WHERE c."world_id" = holder."world_id" AND c."owner_player_id" = holder."player_id"
        );
    SELECT coalesce(sum("quantity"), 0) INTO held FROM "coin_sources";
    CONTINUE WHEN held = 0;

    INSERT INTO "asset_transactions" ("world_id", "transaction_type", "description", "game_time")
    SELECT holder."world_id", 'BANK_TRANSFER', 'Coins moved from the stores into accounts',
      c."anchor_game_time" + CASE WHEN c."paused" THEN interval '0' ELSE (now() - c."anchor_real_time") * c."speed_multiplier"::double precision END
    FROM "game_clocks" c WHERE c."world_id" = holder."world_id"
    RETURNING "id" INTO posting;
    INSERT INTO "asset_journal_entries" ("transaction_id", "account_id", "asset_definition_id", "quantity_delta")
    SELECT posting, s."account_id", 'coins', -s."quantity" FROM "coin_sources" s;
    UPDATE "asset_balances" v SET "quantity" = 0 FROM "coin_sources" s
    WHERE v."account_id" = s."account_id" AND v."asset_definition_id" = 'coins';

    remaining := held;
    FOR target IN
      SELECT k."account_id", CASE WHEN k."bank_building_id" IS NULL THEN default_limit ELSE bank_limit END AS "room"
      FROM "bank_accounts" k LEFT JOIN "buildings" b ON b."id" = k."bank_building_id"
      WHERE k."world_id" = holder."world_id" AND k."player_id" = holder."player_id"
        AND (b."id" IS NULL OR (b."status" = 'active' AND b."damaged_at" IS NULL))
      ORDER BY k."bank_building_id" IS NOT NULL, b."construction_completes_at", b."id"
    LOOP
      portion := least(remaining, target."room");
      EXIT WHEN portion = 0;
      INSERT INTO "asset_journal_entries" ("transaction_id", "account_id", "asset_definition_id", "quantity_delta") VALUES (posting, target."account_id", 'coins', portion);
      INSERT INTO "asset_balances" ("account_id", "asset_definition_id", "quantity") VALUES (target."account_id", 'coins', portion);
      remaining := remaining - portion;
    END LOOP;
    IF remaining > 0 THEN
      SELECT k."account_id" INTO opened FROM "bank_accounts" k
      WHERE k."world_id" = holder."world_id" AND k."player_id" = holder."player_id" AND k."bank_building_id" IS NULL;
      INSERT INTO "asset_journal_entries" ("transaction_id", "account_id", "asset_definition_id", "quantity_delta") VALUES (posting, opened, 'coins', remaining);
      UPDATE "asset_balances" SET "quantity" = "quantity" + remaining WHERE "account_id" = opened AND "asset_definition_id" = 'coins';
    END IF;
  END LOOP;

  -- A convoy that carried nothing but coins has nothing left to bring.
  UPDATE "convoys" c SET "status" = 'arrived'
  WHERE c."status" = 'travelling'
    AND NOT EXISTS (SELECT 1 FROM "asset_balances" v WHERE v."account_id" = c."inventory_account_id" AND v."quantity" > 0)
    AND NOT EXISTS (SELECT 1 FROM "asset_instances" i WHERE i."account_id" = c."inventory_account_id");
END $$;
