CREATE TYPE "public"."account_type" AS ENUM('PLAYER', 'BUILDING', 'ARMY', 'ESCROW', 'SYSTEM');--> statement-breakpoint
CREATE TYPE "public"."asset_class" AS ENUM('fungible', 'unique');--> statement-breakpoint
CREATE TYPE "public"."asset_instance_status" AS ENUM('active', 'destroyed');--> statement-breakpoint
CREATE TABLE "game_clocks" (
	"world_id" uuid PRIMARY KEY NOT NULL,
	"anchor_real_time" timestamp with time zone NOT NULL,
	"anchor_game_time" timestamp with time zone NOT NULL,
	"speed_multiplier" numeric(10, 4) DEFAULT 1 NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_clocks_speed_positive" CHECK ("game_clocks"."speed_multiplier" > 0)
);
--> statement-breakpoint
CREATE TABLE "asset_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"account_type" "account_type" NOT NULL,
	"owner_player_id" uuid,
	"system_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_accounts_owner_matches_type" CHECK (("asset_accounts"."account_type" = 'PLAYER') = ("asset_accounts"."owner_player_id" is not null)
        and ("asset_accounts"."account_type" = 'SYSTEM') = ("asset_accounts"."system_key" is not null))
);
--> statement-breakpoint
CREATE TABLE "asset_balances" (
	"account_id" uuid NOT NULL,
	"asset_definition_id" text NOT NULL,
	"quantity" bigint NOT NULL,
	CONSTRAINT "asset_balances_account_id_asset_definition_id_pk" PRIMARY KEY("account_id","asset_definition_id"),
	CONSTRAINT "asset_balances_not_negative" CHECK ("asset_balances"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "asset_definitions" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"asset_class" "asset_class" NOT NULL,
	"is_tradeable" boolean NOT NULL,
	"is_stackable" boolean NOT NULL,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text DEFAULT 'static' NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "asset_instances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_definition_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"instance_properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "asset_instance_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_journal_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "asset_journal_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"transaction_id" bigint NOT NULL,
	"account_id" uuid NOT NULL,
	"asset_definition_id" text NOT NULL,
	"quantity_delta" bigint NOT NULL,
	"unique_asset_instance_id" uuid,
	CONSTRAINT "asset_journal_entries_delta_valid" CHECK ("asset_journal_entries"."quantity_delta" <> 0
        and ("asset_journal_entries"."unique_asset_instance_id" is null or "asset_journal_entries"."quantity_delta" in (-1, 1)))
);
--> statement-breakpoint
CREATE TABLE "asset_transactions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "asset_transactions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"world_id" uuid NOT NULL,
	"transaction_type" text NOT NULL,
	"actor_player_id" uuid,
	"reference_type" text,
	"reference_id" text,
	"description" text NOT NULL,
	"game_time" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_clocks" ADD CONSTRAINT "game_clocks_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_accounts" ADD CONSTRAINT "asset_accounts_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_accounts" ADD CONSTRAINT "asset_accounts_owner_player_id_players_id_fk" FOREIGN KEY ("owner_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_balances" ADD CONSTRAINT "asset_balances_account_id_asset_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_balances" ADD CONSTRAINT "asset_balances_asset_definition_id_asset_definitions_id_fk" FOREIGN KEY ("asset_definition_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_instances" ADD CONSTRAINT "asset_instances_asset_definition_id_asset_definitions_id_fk" FOREIGN KEY ("asset_definition_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_instances" ADD CONSTRAINT "asset_instances_account_id_asset_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_journal_entries" ADD CONSTRAINT "asset_journal_entries_transaction_id_asset_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."asset_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_journal_entries" ADD CONSTRAINT "asset_journal_entries_account_id_asset_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_journal_entries" ADD CONSTRAINT "asset_journal_entries_asset_definition_id_asset_definitions_id_fk" FOREIGN KEY ("asset_definition_id") REFERENCES "public"."asset_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_journal_entries" ADD CONSTRAINT "asset_journal_entries_unique_asset_instance_id_asset_instances_id_fk" FOREIGN KEY ("unique_asset_instance_id") REFERENCES "public"."asset_instances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transactions" ADD CONSTRAINT "asset_transactions_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_transactions" ADD CONSTRAINT "asset_transactions_actor_player_id_players_id_fk" FOREIGN KEY ("actor_player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "asset_accounts_world_player_unique" ON "asset_accounts" USING btree ("world_id","owner_player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_accounts_world_system_key_unique" ON "asset_accounts" USING btree ("world_id","system_key");--> statement-breakpoint
CREATE INDEX "asset_instances_account_id_idx" ON "asset_instances" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "asset_journal_entries_transaction_idx" ON "asset_journal_entries" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "asset_journal_entries_account_idx" ON "asset_journal_entries" USING btree ("account_id","transaction_id");--> statement-breakpoint
CREATE INDEX "asset_journal_entries_instance_idx" ON "asset_journal_entries" USING btree ("unique_asset_instance_id");--> statement-breakpoint
CREATE INDEX "asset_transactions_reference_idx" ON "asset_transactions" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE INDEX "asset_transactions_actor_idx" ON "asset_transactions" USING btree ("actor_player_id","transaction_type");--> statement-breakpoint
-- The ledger is append-only (spec 9.5): corrections are new transactions.
CREATE FUNCTION reject_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The asset ledger is append-only: % on % is not allowed', TG_OP, TG_TABLE_NAME;
END;
$$;--> statement-breakpoint
CREATE TRIGGER asset_transactions_append_only BEFORE UPDATE OR DELETE ON "asset_transactions"
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();--> statement-breakpoint
CREATE TRIGGER asset_journal_entries_append_only BEFORE UPDATE OR DELETE ON "asset_journal_entries"
  FOR EACH ROW EXECUTE FUNCTION reject_ledger_change();
