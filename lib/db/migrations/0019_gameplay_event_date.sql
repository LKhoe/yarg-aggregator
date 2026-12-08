-- Events keep only a calendar day: no time, no end.
ALTER TABLE "gameplay_event" ADD COLUMN "date" date;--> statement-breakpoint
-- Existing rows: the day of their start. starts_at holds UTC wall time (Drizzle writes toISOString()),
-- so it is read as UTC and converted to Brazil's time zone, where the events happen: a party that
-- started at 22:00 in São Paulo (01:00 UTC the next day) keeps its own day.
UPDATE "gameplay_event"
   SET "date" = (("starts_at" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date
 WHERE "date" IS NULL;
