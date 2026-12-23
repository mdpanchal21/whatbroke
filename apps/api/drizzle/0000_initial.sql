CREATE TABLE "aws_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text DEFAULT 'aws' NOT NULL,
	"name" text NOT NULL,
	"region" text NOT NULL,
	"external_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"role_arn" text,
	"document_name" text,
	"log_path" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aws_connections_external_id_unique" UNIQUE("external_id"),
	CONSTRAINT "aws_connections_id_user" UNIQUE("id","user_id"),
	CONSTRAINT "aws_connections_kind" CHECK ("aws_connections"."kind" IN ('aws', 'demo')),
	CONSTRAINT "aws_connections_status" CHECK ("aws_connections"."status" IN ('pending', 'connected', 'error')),
	CONSTRAINT "aws_connections_name_length" CHECK (length("aws_connections"."name") BETWEEN 1 AND 100),
	CONSTRAINT "aws_connections_role_arn" CHECK ("aws_connections"."role_arn" ~ '^arn:aws[a-z-]*:iam::[0-9]{12}:role/.+$'),
	CONSTRAINT "aws_connections_log_path" CHECK ("aws_connections"."log_path" LIKE '/%'),
	CONSTRAINT "aws_connections_connected_is_complete" CHECK ("aws_connections"."status" <> 'connected' OR "aws_connections"."kind" = 'demo'
        OR ("aws_connections"."role_arn" IS NOT NULL AND "aws_connections"."document_name" IS NOT NULL AND "aws_connections"."log_path" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "servers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"instance_id" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"is_online" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "servers_id_user" UNIQUE("id","user_id"),
	CONSTRAINT "servers_connection_instance" UNIQUE("connection_id","instance_id"),
	CONSTRAINT "servers_instance_id" CHECK ("servers"."instance_id" ~ '^i-[0-9a-f]{8,17}$')
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" "bytea" PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_email_lowercase" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
ALTER TABLE "aws_connections" ADD CONSTRAINT "aws_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servers" ADD CONSTRAINT "servers_connection_user_fk" FOREIGN KEY ("connection_id","user_id") REFERENCES "public"."aws_connections"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aws_connections_user_idx" ON "aws_connections" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "servers_user_idx" ON "servers" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");