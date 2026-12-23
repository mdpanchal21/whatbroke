CREATE TABLE "problems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"instance_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"title" text NOT NULL,
	"trace" text NOT NULL,
	"count" integer NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fixed_at" timestamp with time zone,
	"came_back" boolean DEFAULT false NOT NULL,
	CONSTRAINT "problems_server_fingerprint" UNIQUE("connection_id","instance_id","fingerprint")
);
--> statement-breakpoint
ALTER TABLE "saved_log_positions" ADD COLUMN "open_error" text;--> statement-breakpoint
ALTER TABLE "problems" ADD CONSTRAINT "problems_connection_user_fk" FOREIGN KEY ("connection_id","user_id") REFERENCES "public"."aws_connections"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "problems_user_idx" ON "problems" USING btree ("user_id","last_seen_at");