ALTER TABLE "armies" ADD COLUMN "name" text;--> statement-breakpoint
-- Armies in the field get a name for their number and size: "Army 3" becomes "3rd Platoon".
UPDATE "armies" AS a SET "name" = CASE
	WHEN a."status" = 'disbanded' THEN 'Army ' || a."number"
	ELSE a."number" || CASE
		WHEN a."number" % 100 BETWEEN 11 AND 13 THEN 'th'
		WHEN a."number" % 10 = 1 THEN 'st'
		WHEN a."number" % 10 = 2 THEN 'nd'
		WHEN a."number" % 10 = 3 THEN 'rd'
		ELSE 'th'
	END || CASE
		WHEN s."size" >= 20000 THEN ' Corps'
		WHEN s."size" >= 5000 THEN ' Division'
		WHEN s."size" >= 1000 THEN ' Brigade'
		WHEN s."size" >= 250 THEN ' Battalion'
		WHEN s."size" >= 60 THEN ' Company'
		WHEN s."size" >= 16 THEN ' Platoon'
		WHEN s."size" >= 5 THEN ' Squad'
		ELSE ' Team'
	END
END
FROM (
	SELECT x."id", coalesce(sum(b."quantity"), 0) AS "size"
	FROM "armies" x
	LEFT JOIN "asset_balances" b ON b."account_id" = x."inventory_account_id"
	GROUP BY x."id"
) AS s
WHERE s."id" = a."id";--> statement-breakpoint
ALTER TABLE "armies" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "colour" integer;--> statement-breakpoint
-- In the order in which they registered.
UPDATE "players" AS p SET "colour" = r."n"
FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS "n" FROM "players") AS r
WHERE r."id" = p."id";--> statement-breakpoint
ALTER TABLE "players" ALTER COLUMN "colour" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_colour_unique" UNIQUE("colour");
