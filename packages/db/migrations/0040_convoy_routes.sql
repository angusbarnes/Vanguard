ALTER TABLE "armies" ADD COLUMN "via" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "convoys" ADD COLUMN "via" jsonb DEFAULT '[]'::jsonb NOT NULL;