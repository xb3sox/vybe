ALTER TYPE "public"."report_target_type" ADD VALUE 'MESSAGE';
--> statement-breakpoint
CREATE INDEX "message_sender_created_idx" ON "message" USING btree ("sender_id","created_at");
