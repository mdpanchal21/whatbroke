CREATE TABLE "saved_log_lines" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "saved_log_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"instance_id" text NOT NULL,
	"text" text NOT NULL,
	"notice" boolean DEFAULT false NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_log_positions" (
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"instance_id" text NOT NULL,
	"inode" text NOT NULL,
	"offset" text NOT NULL,
	CONSTRAINT "saved_log_positions_connection_id_instance_id_pk" PRIMARY KEY("connection_id","instance_id")
);
--> statement-breakpoint
ALTER TABLE "aws_connections" ADD COLUMN "save_logs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_log_lines" ADD CONSTRAINT "saved_log_lines_connection_user_fk" FOREIGN KEY ("connection_id","user_id") REFERENCES "public"."aws_connections"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_log_positions" ADD CONSTRAINT "saved_log_positions_connection_user_fk" FOREIGN KEY ("connection_id","user_id") REFERENCES "public"."aws_connections"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_log_lines_server_idx" ON "saved_log_lines" USING btree ("connection_id","instance_id","id");--> statement-breakpoint
CREATE INDEX "saved_log_lines_saved_at_idx" ON "saved_log_lines" USING btree ("saved_at");