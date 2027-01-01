CREATE TABLE "paying_choices" (
	"world_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"any_account" boolean DEFAULT false NOT NULL,
	"goods_account_id" uuid,
	CONSTRAINT "paying_choices_world_id_player_id_pk" PRIMARY KEY("world_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "paying_choices" ADD CONSTRAINT "paying_choices_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paying_choices" ADD CONSTRAINT "paying_choices_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paying_choices" ADD CONSTRAINT "paying_choices_goods_account_id_asset_accounts_id_fk" FOREIGN KEY ("goods_account_id") REFERENCES "public"."asset_accounts"("id") ON DELETE set null ON UPDATE no action;