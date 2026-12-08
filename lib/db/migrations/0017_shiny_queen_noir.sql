CREATE TABLE "gameplay_event_play" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"source_key" text NOT NULL,
	"played_at" timestamp NOT NULL,
	"title" text NOT NULL,
	"artist" text NOT NULL,
	"charter" text,
	"song_id" text,
	"band_score" integer NOT NULL,
	"band_stars" integer NOT NULL,
	"song_speed" double precision NOT NULL,
	"has_bots" boolean DEFAULT false NOT NULL,
	"players" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gameplay_event_play" ADD CONSTRAINT "gameplay_event_play_event_id_gameplay_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."gameplay_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameplay_event_play" ADD CONSTRAINT "gameplay_event_play_song_id_song_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."song"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gameplay_event_play_source_idx" ON "gameplay_event_play" USING btree ("event_id","source_key");--> statement-breakpoint
CREATE INDEX "gameplay_event_play_event_idx" ON "gameplay_event_play" USING btree ("event_id","played_at");