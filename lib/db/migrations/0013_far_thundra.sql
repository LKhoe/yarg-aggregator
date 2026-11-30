CREATE TABLE "artist_origin_decision" (
	"name_key" text PRIMARY KEY NOT NULL,
	"origin" text NOT NULL,
	"source" text NOT NULL,
	"decided_by" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "origin_source" text;--> statement-breakpoint
CREATE INDEX "artist_origin_idx" ON "artist" USING btree ("origin") WHERE "artist"."origin" IS NOT NULL;