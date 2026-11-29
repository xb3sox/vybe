ALTER TABLE "payout" DROP CONSTRAINT "payout_operationKey_unique";--> statement-breakpoint
ALTER TABLE "money_movement" DROP CONSTRAINT "money_movement_has_subject";--> statement-breakpoint
ALTER TABLE "conversation" DROP CONSTRAINT "conversation_experience_id_experience_id_fk";
--> statement-breakpoint
DROP INDEX "booking_guest_slot_confirmed_key";--> statement-breakpoint
-- The (payment, booking) unique key must exist before the ledger FK that targets it.
ALTER TABLE "payment" ADD CONSTRAINT "payment_id_booking_key" UNIQUE("id","booking_id");--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_payment_booking_fk" FOREIGN KEY ("payment_id","booking_id") REFERENCES "public"."payment"("id","booking_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_guest_slot_active_key" ON "booking" USING btree ("guest_id","slot_id") WHERE "booking"."status" IN ('PENDING_PAYMENT', 'CONFIRMED');--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_host_operation_key" UNIQUE("host_id","operation_key");--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_subtotal_consistent" CHECK ("booking"."subtotal_halalas"::bigint = "booking"."unit_price_halalas"::bigint * "booking"."guests"::bigint);--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_pending_hold_expires" CHECK ("booking"."status" <> 'PENDING_PAYMENT' OR "booking"."hold_expires_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_subject_by_type" CHECK (("money_movement"."type" IN ('CAPTURE', 'REFUND') AND "money_movement"."payment_id" IS NOT NULL AND "money_movement"."booking_id" IS NOT NULL AND "money_movement"."payout_id" IS NULL)
        OR ("money_movement"."type" = 'PAYOUT' AND "money_movement"."payout_id" IS NOT NULL AND "money_movement"."payment_id" IS NULL AND "money_movement"."booking_id" IS NULL));