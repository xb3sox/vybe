CREATE TABLE "ops_resolution" (
	"id" text PRIMARY KEY NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"note" text NOT NULL,
	"resolved_by_id" text NOT NULL,
	"resolved_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ops_resolution_target_type_valid" CHECK ("ops_resolution"."target_type" IN ('booking_refund', 'booking_charge'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ops_resolution_target_key" ON "ops_resolution" USING btree ("target_type","target_id");