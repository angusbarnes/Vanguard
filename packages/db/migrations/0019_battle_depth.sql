CREATE TYPE "public"."army_stance" AS ENUM('standard', 'assault', 'hold');--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "next_fire_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "stance" "army_stance" DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "wounds" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "wounded_at" timestamp with time zone DEFAULT 'epoch' NOT NULL;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "bombard" jsonb;--> statement-breakpoint
ALTER TABLE "armies" ADD COLUMN "next_bombard_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "battle_participants" ADD COLUMN "dug_in" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "battle_rounds" ADD COLUMN "conditions" jsonb DEFAULT '{}'::jsonb NOT NULL;