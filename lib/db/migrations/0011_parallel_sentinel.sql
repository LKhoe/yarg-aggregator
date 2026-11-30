CREATE TABLE "name_alias" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"alias_key" text NOT NULL,
	"target_key" text NOT NULL,
	"target_name" text NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "album" ADD COLUMN "name_key" text;--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "name_key" text;--> statement-breakpoint
ALTER TABLE "genre" ADD COLUMN "name_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "name_alias_kind_alias_key_uidx" ON "name_alias" USING btree ("kind","alias_key");--> statement-breakpoint
ALTER TABLE "album" ADD CONSTRAINT "album_name_key_unique" UNIQUE("name_key");--> statement-breakpoint
ALTER TABLE "artist" ADD CONSTRAINT "artist_name_key_unique" UNIQUE("name_key");--> statement-breakpoint
ALTER TABLE "genre" ADD CONSTRAINT "genre_name_key_unique" UNIQUE("name_key");