CREATE TABLE "honored_graves" (
	"player_id" uuid NOT NULL,
	"battle_id" uuid NOT NULL,
	"honored_at" timestamp with time zone NOT NULL,
	CONSTRAINT "honored_graves_player_id_battle_id_pk" PRIMARY KEY("player_id","battle_id")
);
--> statement-breakpoint
ALTER TABLE "honored_graves" ADD CONSTRAINT "honored_graves_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "honored_graves" ADD CONSTRAINT "honored_graves_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE cascade ON UPDATE no action;