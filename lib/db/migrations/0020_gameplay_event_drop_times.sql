DROP INDEX "gameplay_event_starts_at_idx";--> statement-breakpoint
ALTER TABLE "gameplay_event" ALTER COLUMN "date" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "gameplay_event_date_idx" ON "gameplay_event" USING btree ("date" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "gameplay_event" DROP COLUMN "starts_at";--> statement-breakpoint
ALTER TABLE "gameplay_event" DROP COLUMN "ends_at";