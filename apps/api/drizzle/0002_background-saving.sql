ALTER TABLE "servers" ADD COLUMN "next_save_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "last_save_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "save_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "servers" ADD COLUMN "save_error" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "servers_next_save_idx" ON "servers" USING btree ("next_save_at");