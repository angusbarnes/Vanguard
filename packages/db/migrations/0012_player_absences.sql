CREATE TABLE "player_absences" (
	"world_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"since" timestamp with time zone NOT NULL,
	CONSTRAINT "player_absences_world_id_player_id_pk" PRIMARY KEY("world_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "player_absences" ADD CONSTRAINT "player_absences_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_absences" ADD CONSTRAINT "player_absences_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;