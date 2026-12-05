CREATE TABLE "host_verification" (
	"user_id" text PRIMARY KEY NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_by_id" text
);
--> statement-breakpoint
ALTER TABLE "host_verification" ADD CONSTRAINT "host_verification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_verification" ADD CONSTRAINT "host_verification_verified_by_id_user_id_fk" FOREIGN KEY ("verified_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "host_verification_verified_by_idx" ON "host_verification" USING btree ("verified_by_id");