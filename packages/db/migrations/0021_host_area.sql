CREATE TABLE "host_earning" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"host_id" text NOT NULL,
	"held_halalas" integer NOT NULL,
	"fee_halalas" integer NOT NULL,
	"amount_halalas" integer NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_earning_bookingId_unique" UNIQUE("booking_id"),
	CONSTRAINT "host_earning_amounts_non_negative" CHECK ("host_earning"."held_halalas" >= 0 AND "host_earning"."fee_halalas" >= 0 AND "host_earning"."amount_halalas" >= 0)
);
--> statement-breakpoint
CREATE TABLE "host_earning_adjustment" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"host_id" text NOT NULL,
	"held_halalas" integer NOT NULL,
	"amount_halalas" integer NOT NULL,
	"applied_halalas" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_earning_adjustment_booking_held_key" UNIQUE("booking_id","held_halalas"),
	CONSTRAINT "host_earning_adjustment_amounts_valid" CHECK ("host_earning_adjustment"."held_halalas" >= 0 AND "host_earning_adjustment"."amount_halalas" > 0 AND "host_earning_adjustment"."applied_halalas" >= 0 AND "host_earning_adjustment"."applied_halalas" <= "host_earning_adjustment"."amount_halalas")
);
--> statement-breakpoint
CREATE TABLE "host_profile" (
	"user_id" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"bio_ar" text DEFAULT '' NOT NULL,
	"bio_en" text DEFAULT '' NOT NULL,
	"city" text NOT NULL,
	"phone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_destination" (
	"host_id" text PRIMARY KEY NOT NULL,
	"holder_name" text NOT NULL,
	"iban_ciphertext" text NOT NULL,
	"iban_last4" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_destination_snapshot" (
	"payout_id" text PRIMARY KEY NOT NULL,
	"holder_name" text NOT NULL,
	"iban_ciphertext" text NOT NULL,
	"iban_last4" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "slot_cancellation" (
	"slot_id" text PRIMARY KEY NOT NULL,
	"cancelled_by_id" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_object_deletion" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "host_earning" ADD CONSTRAINT "host_earning_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_earning" ADD CONSTRAINT "host_earning_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_earning_adjustment" ADD CONSTRAINT "host_earning_adjustment_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_earning_adjustment" ADD CONSTRAINT "host_earning_adjustment_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_profile" ADD CONSTRAINT "host_profile_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destination" ADD CONSTRAINT "payout_destination_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destination_snapshot" ADD CONSTRAINT "payout_destination_snapshot_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slot_cancellation" ADD CONSTRAINT "slot_cancellation_slot_id_availability_slot_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."availability_slot"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "host_earning_host_created_idx" ON "host_earning" USING btree ("host_id","created_at");--> statement-breakpoint
CREATE INDEX "host_earning_adjustment_host_idx" ON "host_earning_adjustment" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "upload_object_deletion_created_idx" ON "upload_object_deletion" USING btree ("created_at");