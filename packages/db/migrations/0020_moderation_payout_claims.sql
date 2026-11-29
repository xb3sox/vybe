CREATE TABLE "payout_claim" (
	"id" text PRIMARY KEY NOT NULL,
	"payout_id" text NOT NULL,
	"claimed_by_id" text NOT NULL,
	"claimed_by_name" text NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"transfer_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_claim_payoutId_unique" UNIQUE("payout_id")
);
--> statement-breakpoint
ALTER TABLE "payout_claim" ADD CONSTRAINT "payout_claim_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_claim_transfer_reference_key" ON "payout_claim" USING btree ("transfer_reference") WHERE "payout_claim"."transfer_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payout_claim_claimed_by_idx" ON "payout_claim" USING btree ("claimed_by_id");