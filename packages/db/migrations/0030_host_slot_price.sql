CREATE TABLE "slot_price" (
	"slot_id" text PRIMARY KEY NOT NULL,
	"price_halalas" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slot_price_halalas_non_negative" CHECK ("slot_price"."price_halalas" >= 0)
);
--> statement-breakpoint
ALTER TABLE "slot_price" ADD CONSTRAINT "slot_price_slot_id_availability_slot_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."availability_slot"("id") ON DELETE cascade ON UPDATE no action;