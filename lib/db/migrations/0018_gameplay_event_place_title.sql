-- Events no longer have a title: it is shown as "<place> · <date>", so the place becomes required.
-- Keep what existing rows had before dropping the column:
-- 1. A title that says more than the place is kept at the top of the notes (nothing is lost).
UPDATE "gameplay_event"
   SET "description" = left(
         btrim("title") || CASE WHEN coalesce(btrim("description"), '') = '' THEN '' ELSE E'\n\n' || "description" END,
         4000)
 WHERE coalesce(btrim("location_name"), '') <> ''
   AND lower(btrim("title")) <> lower(btrim("location_name"));--> statement-breakpoint
-- 2. An event without a place name (only a map pin, or nothing) takes its old title as the place.
UPDATE "gameplay_event"
   SET "location_name" = left(btrim("title"), 200)
 WHERE coalesce(btrim("location_name"), '') = '';--> statement-breakpoint
ALTER TABLE "gameplay_event" ALTER COLUMN "location_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "gameplay_event" DROP COLUMN "title";
