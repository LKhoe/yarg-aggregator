CREATE TYPE "public"."gameplay_media_kind" AS ENUM('video', 'photo');--> statement-breakpoint
CREATE TYPE "public"."gameplay_media_status" AS ENUM('uploading', 'ready');--> statement-breakpoint
CREATE TABLE "gameplay_event" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"starts_at" timestamp NOT NULL,
	"ends_at" timestamp,
	"location_name" text,
	"latitude" double precision,
	"longitude" double precision,
	"share_token" text,
	"share_key_hash" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "gameplay_event_share_token_unique" UNIQUE("share_token")
);
--> statement-breakpoint
CREATE TABLE "gameplay_media" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"kind" "gameplay_media_kind" NOT NULL,
	"status" "gameplay_media_status" DEFAULT 'uploading' NOT NULL,
	"object_key" text NOT NULL,
	"thumb_key" text,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"width" integer,
	"height" integer,
	"duration_ms" integer,
	"compressed" boolean DEFAULT true NOT NULL,
	"caption" text,
	"upload_id" text,
	"upload_parts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gameplay_media_song" (
	"id" text PRIMARY KEY NOT NULL,
	"media_id" text NOT NULL,
	"song_id" text NOT NULL,
	"start_seconds" integer
);
--> statement-breakpoint
ALTER TABLE "gameplay_event" ADD CONSTRAINT "gameplay_event_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_media" ADD CONSTRAINT "gameplay_media_event_id_gameplay_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."gameplay_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_media" ADD CONSTRAINT "gameplay_media_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_media_song" ADD CONSTRAINT "gameplay_media_song_media_id_gameplay_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."gameplay_media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_media_song" ADD CONSTRAINT "gameplay_media_song_song_id_song_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."song"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gameplay_event_starts_at_idx" ON "gameplay_event" USING btree ("starts_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "gameplay_media_event_id_idx" ON "gameplay_media" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE INDEX "gameplay_media_status_idx" ON "gameplay_media" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "gameplay_media_song_media_id_idx" ON "gameplay_media_song" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "gameplay_media_song_song_id_idx" ON "gameplay_media_song" USING btree ("song_id");