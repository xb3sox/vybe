CREATE TYPE "public"."booking_charge_kind" AS ENUM('INITIAL', 'AMEND');--> statement-breakpoint
CREATE TYPE "public"."booking_charge_status" AS ENUM('PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REVIEW');--> statement-breakpoint
CREATE TYPE "public"."booking_refund_kind" AS ENUM('CANCEL', 'AMEND', 'LATE');--> statement-breakpoint
CREATE TYPE "public"."booking_refund_status" AS ENUM('PENDING', 'SUCCEEDED');--> statement-breakpoint
CREATE TABLE "booking_charge" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"payment_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" "booking_charge_kind" NOT NULL,
	"status" "booking_charge_status" DEFAULT 'PENDING' NOT NULL,
	"amount_halalas" integer NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"provider" text NOT NULL,
	"provider_ref" text,
	"provider_charge_ref" text,
	"redirect_url" text,
	"method" text,
	"guests" integer NOT NULL,
	"new_subtotal_halalas" integer,
	"new_service_fee_halalas" integer,
	"new_total_halalas" integer,
	"booking_version" integer,
	"hold_expires_at" timestamp with time zone NOT NULL,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_charge_provider_ref_key" UNIQUE("provider","provider_ref"),
	CONSTRAINT "booking_charge_amount_positive" CHECK ("booking_charge"."amount_halalas" > 0),
	CONSTRAINT "booking_charge_guests_positive" CHECK ("booking_charge"."guests" > 0),
	CONSTRAINT "booking_charge_amend_terms" CHECK ("booking_charge"."kind" <> 'AMEND' OR ("booking_charge"."new_subtotal_halalas" IS NOT NULL AND "booking_charge"."new_service_fee_halalas" IS NOT NULL AND "booking_charge"."new_total_halalas" IS NOT NULL AND "booking_charge"."booking_version" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "booking_refund" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"payment_id" text NOT NULL,
	"charge_id" text NOT NULL,
	"kind" "booking_refund_kind" NOT NULL,
	"status" "booking_refund_status" DEFAULT 'PENDING' NOT NULL,
	"provider" text NOT NULL,
	"provider_charge_ref" text NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"amount_halalas" integer NOT NULL,
	"base_refunded_halalas" integer NOT NULL,
	"refunded_halalas" integer DEFAULT 0 NOT NULL,
	"posted_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_refund_amount_positive" CHECK ("booking_refund"."amount_halalas" > 0),
	CONSTRAINT "booking_refund_amounts_valid" CHECK ("booking_refund"."base_refunded_halalas" >= 0 AND "booking_refund"."refunded_halalas" >= 0 AND "booking_refund"."refunded_halalas" <= "booking_refund"."amount_halalas")
);
--> statement-breakpoint
ALTER TABLE "booking_charge" ADD CONSTRAINT "booking_charge_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_charge" ADD CONSTRAINT "booking_charge_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_charge" ADD CONSTRAINT "booking_charge_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_refund" ADD CONSTRAINT "booking_refund_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_refund" ADD CONSTRAINT "booking_refund_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_refund" ADD CONSTRAINT "booking_refund_charge_id_booking_charge_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."booking_charge"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_charge_one_pending_amend_key" ON "booking_charge" USING btree ("booking_id") WHERE "booking_charge"."kind" = 'AMEND' AND "booking_charge"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "booking_charge_booking_idx" ON "booking_charge" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "booking_charge_status_hold_idx" ON "booking_charge" USING btree ("status","hold_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "booking_refund_one_open_per_charge_key" ON "booking_refund" USING btree ("charge_id") WHERE "booking_refund"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "booking_refund_booking_idx" ON "booking_refund" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "booking_refund_status_created_idx" ON "booking_refund" USING btree ("status","created_at");