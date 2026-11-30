CREATE TABLE "name_review_ignore" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"signature" text NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "name_review_ignore_kind_signature_uidx" ON "name_review_ignore" USING btree ("kind","signature");