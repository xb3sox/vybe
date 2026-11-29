CREATE TYPE "public"."account_type" AS ENUM('INDIVIDUAL', 'BUSINESS');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('GUEST', 'HOST', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."cancellation_policy" AS ENUM('FLEXIBLE', 'MODERATE', 'STRICT');--> statement-breakpoint
CREATE TYPE "public"."experience_category" AS ENUM('DESERT', 'HERITAGE', 'FOOD', 'ADVENTURE', 'NATURE', 'SEA', 'ARTS', 'WORKSHOP', 'WELLNESS', 'SPORTS', 'FAMILY');--> statement-breakpoint
CREATE TYPE "public"."experience_status" AS ENUM('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."slot_status" AS ENUM('OPEN', 'FULL', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."booking_payment_status" AS ENUM('PENDING', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."money_movement_type" AS ENUM('CAPTURE', 'REFUND', 'PAYOUT');--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('PENDING', 'PAID', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('BOOKING_CONFIRMED', 'BOOKING_CANCELLED', 'BOOKING_AMENDED', 'NEW_BOOKING', 'REVIEW_RECEIVED', 'COMPLETION', 'REMINDER', 'MESSAGE', 'COMMUNITY', 'PAYOUT', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."reminder_window" AS ENUM('H24', 'H2');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('OPEN', 'RESOLVED', 'DISMISSED');--> statement-breakpoint
CREATE TYPE "public"."report_target_type" AS ENUM('EXPERIENCE', 'USER', 'POST', 'REVIEW', 'COMMUNITY');--> statement-breakpoint
CREATE TYPE "public"."upload_status" AS ENUM('PENDING', 'ATTACHED', 'DELETED');--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "availability_slot" (
	"id" text PRIMARY KEY NOT NULL,
	"experience_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"capacity" integer NOT NULL,
	"seats_left" integer NOT NULL,
	"status" "slot_status" DEFAULT 'OPEN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_slot_experience_start_key" UNIQUE("experience_id","starts_at"),
	CONSTRAINT "availability_slot_id_experience_key" UNIQUE("id","experience_id"),
	CONSTRAINT "availability_slot_capacity_positive" CHECK ("availability_slot"."capacity" > 0),
	CONSTRAINT "availability_slot_seats_range" CHECK ("availability_slot"."seats_left" >= 0 AND "availability_slot"."seats_left" <= "availability_slot"."capacity"),
	CONSTRAINT "availability_slot_ends_after_start" CHECK ("availability_slot"."ends_at" > "availability_slot"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "experience" (
	"id" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"slug" text NOT NULL,
	"title_ar" text NOT NULL,
	"title_en" text NOT NULL,
	"tagline_ar" text DEFAULT '' NOT NULL,
	"tagline_en" text DEFAULT '' NOT NULL,
	"description_ar" text NOT NULL,
	"description_en" text NOT NULL,
	"category" "experience_category" NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"audience" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"city" text NOT NULL,
	"district" text,
	"country" text DEFAULT 'SA' NOT NULL,
	"timezone" text DEFAULT 'Asia/Riyadh' NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"meeting_point_ar" text,
	"meeting_point_en" text,
	"price_halalas" integer NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"duration_minutes" integer NOT NULL,
	"min_guests" integer DEFAULT 1 NOT NULL,
	"max_guests" integer NOT NULL,
	"cancellation_policy" "cancellation_policy" DEFAULT 'FLEXIBLE' NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"highlights_ar" text[] DEFAULT '{}'::text[] NOT NULL,
	"highlights_en" text[] DEFAULT '{}'::text[] NOT NULL,
	"included_ar" text[] DEFAULT '{}'::text[] NOT NULL,
	"included_en" text[] DEFAULT '{}'::text[] NOT NULL,
	"to_bring_ar" text[] DEFAULT '{}'::text[] NOT NULL,
	"to_bring_en" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "experience_status" DEFAULT 'DRAFT' NOT NULL,
	"suspended_by_admin" boolean DEFAULT false NOT NULL,
	"paused_by_suspension" boolean DEFAULT false NOT NULL,
	"rejection_note" text,
	"featured" boolean DEFAULT false NOT NULL,
	"rating_average" real DEFAULT 0 NOT NULL,
	"review_count" integer DEFAULT 0 NOT NULL,
	"booking_count" integer DEFAULT 0 NOT NULL,
	"view_count" integer DEFAULT 0 NOT NULL,
	"popularity" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "experience_slug_unique" UNIQUE("slug"),
	CONSTRAINT "experience_price_non_negative" CHECK ("experience"."price_halalas" >= 0),
	CONSTRAINT "experience_duration_positive" CHECK ("experience"."duration_minutes" > 0),
	CONSTRAINT "experience_guests_range" CHECK ("experience"."min_guests" >= 1 AND "experience"."max_guests" >= "experience"."min_guests"),
	CONSTRAINT "experience_rating_range" CHECK ("experience"."rating_average" >= 0 AND "experience"."rating_average" <= 5)
);
--> statement-breakpoint
CREATE TABLE "booking" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"guest_id" text NOT NULL,
	"host_id" text NOT NULL,
	"experience_id" text NOT NULL,
	"slot_id" text NOT NULL,
	"guests" integer NOT NULL,
	"unit_price_halalas" integer NOT NULL,
	"subtotal_halalas" integer NOT NULL,
	"service_fee_halalas" integer NOT NULL,
	"total_halalas" integer NOT NULL,
	"refunded_halalas" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"title_ar" text NOT NULL,
	"title_en" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"cancellation_policy" "cancellation_policy" NOT NULL,
	"status" "booking_status" DEFAULT 'PENDING_PAYMENT' NOT NULL,
	"hold_expires_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"confirmed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by_id" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_code_unique" UNIQUE("code"),
	CONSTRAINT "booking_guests_positive" CHECK ("booking"."guests" > 0),
	CONSTRAINT "booking_amounts_non_negative" CHECK ("booking"."unit_price_halalas" >= 0 AND "booking"."subtotal_halalas" >= 0 AND "booking"."service_fee_halalas" >= 0 AND "booking"."total_halalas" >= 0 AND "booking"."refunded_halalas" >= 0),
	CONSTRAINT "booking_total_consistent" CHECK ("booking"."total_halalas" = "booking"."subtotal_halalas" + "booking"."service_fee_halalas"),
	CONSTRAINT "booking_refund_within_total" CHECK ("booking"."refunded_halalas" <= "booking"."total_halalas"),
	CONSTRAINT "booking_ends_after_start" CHECK ("booking"."ends_at" > "booking"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "review" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"experience_id" text NOT NULL,
	"author_id" text NOT NULL,
	"rating" integer NOT NULL,
	"comment" text NOT NULL,
	"host_reply" text,
	"host_replied_at" timestamp with time zone,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_bookingId_unique" UNIQUE("booking_id"),
	CONSTRAINT "review_rating_range" CHECK ("review"."rating" >= 1 AND "review"."rating" <= 5)
);
--> statement-breakpoint
CREATE TABLE "host_balance" (
	"host_id" text NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"available_halalas" bigint DEFAULT 0 NOT NULL,
	"reserved_halalas" bigint DEFAULT 0 NOT NULL,
	"paid_out_halalas" bigint DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_balance_host_id_currency_pk" PRIMARY KEY("host_id","currency"),
	CONSTRAINT "host_balance_non_negative" CHECK ("host_balance"."available_halalas" >= 0 AND "host_balance"."reserved_halalas" >= 0 AND "host_balance"."paid_out_halalas" >= 0)
);
--> statement-breakpoint
CREATE TABLE "idempotency_key" (
	"actor_id" text NOT NULL,
	"operation" text NOT NULL,
	"key" text NOT NULL,
	"request_fingerprint" text NOT NULL,
	"status_code" integer,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "idempotency_key_actor_id_operation_key_pk" PRIMARY KEY("actor_id","operation","key")
);
--> statement-breakpoint
CREATE TABLE "money_movement" (
	"id" text PRIMARY KEY NOT NULL,
	"type" "money_movement_type" NOT NULL,
	"payment_id" text,
	"booking_id" text,
	"payout_id" text,
	"provider" text NOT NULL,
	"provider_ref" text NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"amount_halalas" integer NOT NULL,
	"operation_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "money_movement_operationKey_unique" UNIQUE("operation_key"),
	CONSTRAINT "money_movement_amount_positive" CHECK ("money_movement"."amount_halalas" > 0),
	CONSTRAINT "money_movement_has_subject" CHECK ("money_movement"."payment_id" IS NOT NULL OR "money_movement"."payout_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "payment" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"user_id" text NOT NULL,
	"amount_halalas" integer NOT NULL,
	"refunded_halalas" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"provider" text NOT NULL,
	"provider_ref" text,
	"method" text,
	"status" "booking_payment_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_bookingId_unique" UNIQUE("booking_id"),
	CONSTRAINT "payment_provider_ref_key" UNIQUE("provider","provider_ref"),
	CONSTRAINT "payment_amounts_valid" CHECK ("payment"."amount_halalas" >= 0 AND "payment"."refunded_halalas" >= 0 AND "payment"."refunded_halalas" <= "payment"."amount_halalas")
);
--> statement-breakpoint
CREATE TABLE "payout" (
	"id" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"amount_halalas" integer NOT NULL,
	"currency" text DEFAULT 'SAR' NOT NULL,
	"method" text DEFAULT 'BANK_TRANSFER' NOT NULL,
	"status" "payout_status" DEFAULT 'PENDING' NOT NULL,
	"destination_label" text,
	"provider_ref" text,
	"note" text,
	"operation_key" text NOT NULL,
	"reviewed_by_id" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_operationKey_unique" UNIQUE("operation_key"),
	CONSTRAINT "payout_amount_positive" CHECK ("payout"."amount_halalas" > 0)
);
--> statement-breakpoint
CREATE TABLE "blocked_user" (
	"blocker_id" text NOT NULL,
	"blocked_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocked_user_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id"),
	CONSTRAINT "blocked_user_not_self" CHECK ("blocked_user"."blocker_id" <> "blocked_user"."blocked_id")
);
--> statement-breakpoint
CREATE TABLE "conversation" (
	"id" text PRIMARY KEY NOT NULL,
	"user_a_id" text NOT NULL,
	"user_b_id" text NOT NULL,
	"experience_id" text,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_read_a_at" timestamp with time zone,
	"last_read_b_at" timestamp with time zone,
	"archived_a_at" timestamp with time zone,
	"archived_b_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_user_order" CHECK ("conversation"."user_a_id" < "conversation"."user_b_id")
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"sender_id" text NOT NULL,
	"body" text NOT NULL,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_sender_client_key" UNIQUE("sender_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "community" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_ar" text NOT NULL,
	"name_en" text NOT NULL,
	"description_ar" text NOT NULL,
	"description_en" text NOT NULL,
	"icon" text DEFAULT '✨' NOT NULL,
	"cover_image" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"city" text,
	"member_count" integer DEFAULT 0 NOT NULL,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_slug_unique" UNIQUE("slug"),
	CONSTRAINT "community_member_count_non_negative" CHECK ("community"."member_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "community_membership" (
	"user_id" text NOT NULL,
	"community_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"muted_at" timestamp with time zone,
	CONSTRAINT "community_membership_user_id_community_id_pk" PRIMARY KEY("user_id","community_id")
);
--> statement-breakpoint
CREATE TABLE "community_post" (
	"id" text PRIMARY KEY NOT NULL,
	"community_id" text NOT NULL,
	"author_id" text NOT NULL,
	"body" text NOT NULL,
	"experience_id" text,
	"like_count" integer DEFAULT 0 NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_post_like_count_non_negative" CHECK ("community_post"."like_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "post_like" (
	"post_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_like_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "favorite" (
	"user_id" text NOT NULL,
	"experience_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorite_user_id_experience_id_pk" PRIMARY KEY("user_id","experience_id")
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"type" "notification_type" NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"link" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reminder" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"user_id" text NOT NULL,
	"window" "reminder_window" NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminder_booking_window_key" UNIQUE("booking_id","window")
);
--> statement-breakpoint
CREATE TABLE "admin_audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"actor_name" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report" (
	"id" text PRIMARY KEY NOT NULL,
	"reporter_id" text NOT NULL,
	"target_type" "report_target_type" NOT NULL,
	"target_id" text NOT NULL,
	"reason" text NOT NULL,
	"details" text,
	"status" "report_status" DEFAULT 'OPEN' NOT NULL,
	"resolved_by_id" text,
	"resolved_by_name" text,
	"resolved_at" timestamp with time zone,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"key" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"width" integer,
	"height" integer,
	"status" "upload_status" DEFAULT 'PENDING' NOT NULL,
	"attached_to_type" text,
	"attached_to_id" text,
	"attached_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_key_unique" UNIQUE("key"),
	CONSTRAINT "upload_size_non_negative" CHECK ("upload"."size_bytes" >= 0)
);
--> statement-breakpoint
-- Hand-edited: map legacy kit roles (user/admin) before converting text -> enum.
ALTER TABLE "user" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
UPDATE "user" SET "role" = CASE WHEN "role" ILIKE '%admin%' THEN 'ADMIN' ELSE 'GUEST' END;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "role" SET DATA TYPE "public"."user_role" USING "role"::"public"."user_role";--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "role" SET DEFAULT 'GUEST'::"public"."user_role";--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "role" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "account_type" "account_type" DEFAULT 'INDIVIDUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "locale" text DEFAULT 'ar' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "host_revoked_by_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "deleted_at" timestamp;--> statement-breakpoint
ALTER TABLE "availability_slot" ADD CONSTRAINT "availability_slot_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experience" ADD CONSTRAINT "experience_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_guest_id_user_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_slot_experience_fk" FOREIGN KEY ("slot_id","experience_id") REFERENCES "public"."availability_slot"("id","experience_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review" ADD CONSTRAINT "review_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review" ADD CONSTRAINT "review_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review" ADD CONSTRAINT "review_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_balance" ADD CONSTRAINT "host_balance_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_user" ADD CONSTRAINT "blocked_user_blocker_id_user_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_user" ADD CONSTRAINT "blocked_user_blocked_id_user_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_user_a_id_user_id_fk" FOREIGN KEY ("user_a_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_user_b_id_user_id_fk" FOREIGN KEY ("user_b_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_conversation_id_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_sender_id_user_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community" ADD CONSTRAINT "community_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_membership" ADD CONSTRAINT "community_membership_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_membership" ADD CONSTRAINT "community_membership_community_id_community_id_fk" FOREIGN KEY ("community_id") REFERENCES "public"."community"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post" ADD CONSTRAINT "community_post_community_id_community_id_fk" FOREIGN KEY ("community_id") REFERENCES "public"."community"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post" ADD CONSTRAINT "community_post_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_post" ADD CONSTRAINT "community_post_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_like" ADD CONSTRAINT "post_like_post_id_community_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_like" ADD CONSTRAINT "post_like_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite" ADD CONSTRAINT "favorite_experience_id_experience_id_fk" FOREIGN KEY ("experience_id") REFERENCES "public"."experience"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_reporter_id_user_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload" ADD CONSTRAINT "upload_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_slot_status_start_idx" ON "availability_slot" USING btree ("status","starts_at");--> statement-breakpoint
CREATE INDEX "experience_host_idx" ON "experience" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "experience_status_city_idx" ON "experience" USING btree ("status","city");--> statement-breakpoint
CREATE INDEX "experience_status_category_idx" ON "experience" USING btree ("status","category");--> statement-breakpoint
CREATE INDEX "experience_status_featured_popularity_idx" ON "experience" USING btree ("status","featured","popularity");--> statement-breakpoint
CREATE INDEX "experience_status_rating_idx" ON "experience" USING btree ("status","rating_average");--> statement-breakpoint
CREATE INDEX "experience_status_price_idx" ON "experience" USING btree ("status","price_halalas");--> statement-breakpoint
CREATE INDEX "experience_status_created_idx" ON "experience" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "booking_guest_slot_confirmed_key" ON "booking" USING btree ("guest_id","slot_id") WHERE "booking"."status" = 'CONFIRMED';--> statement-breakpoint
CREATE INDEX "booking_guest_status_idx" ON "booking" USING btree ("guest_id","status");--> statement-breakpoint
CREATE INDEX "booking_host_status_idx" ON "booking" USING btree ("host_id","status");--> statement-breakpoint
CREATE INDEX "booking_experience_idx" ON "booking" USING btree ("experience_id");--> statement-breakpoint
CREATE INDEX "booking_slot_idx" ON "booking" USING btree ("slot_id");--> statement-breakpoint
CREATE INDEX "booking_status_ends_idx" ON "booking" USING btree ("status","ends_at");--> statement-breakpoint
CREATE INDEX "booking_status_hold_idx" ON "booking" USING btree ("status","hold_expires_at");--> statement-breakpoint
CREATE INDEX "booking_created_idx" ON "booking" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "review_experience_created_idx" ON "review" USING btree ("experience_id","created_at");--> statement-breakpoint
CREATE INDEX "review_author_idx" ON "review" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "idempotency_key_expires_idx" ON "idempotency_key" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "money_movement_payment_idx" ON "money_movement" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "money_movement_booking_idx" ON "money_movement" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "money_movement_payout_idx" ON "money_movement" USING btree ("payout_id");--> statement-breakpoint
CREATE INDEX "money_movement_provider_ref_idx" ON "money_movement" USING btree ("provider","provider_ref");--> statement-breakpoint
CREATE INDEX "payment_user_idx" ON "payment" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payment_status_idx" ON "payment" USING btree ("status");--> statement-breakpoint
CREATE INDEX "payout_host_status_idx" ON "payout" USING btree ("host_id","status");--> statement-breakpoint
CREATE INDEX "payout_status_created_idx" ON "payout" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "blocked_user_blocked_idx" ON "blocked_user" USING btree ("blocked_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_pair_experience_key" ON "conversation" USING btree ("user_a_id","user_b_id","experience_id") WHERE "conversation"."experience_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_pair_direct_key" ON "conversation" USING btree ("user_a_id","user_b_id") WHERE "conversation"."experience_id" IS NULL;--> statement-breakpoint
CREATE INDEX "conversation_user_a_last_idx" ON "conversation" USING btree ("user_a_id","last_message_at");--> statement-breakpoint
CREATE INDEX "conversation_user_b_last_idx" ON "conversation" USING btree ("user_b_id","last_message_at");--> statement-breakpoint
CREATE INDEX "conversation_experience_idx" ON "conversation" USING btree ("experience_id");--> statement-breakpoint
CREATE INDEX "message_conversation_created_idx" ON "message" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "community_member_count_idx" ON "community" USING btree ("member_count");--> statement-breakpoint
CREATE INDEX "community_membership_community_idx" ON "community_membership" USING btree ("community_id");--> statement-breakpoint
CREATE INDEX "community_post_community_created_idx" ON "community_post" USING btree ("community_id","created_at");--> statement-breakpoint
CREATE INDEX "community_post_author_idx" ON "community_post" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "community_post_experience_idx" ON "community_post" USING btree ("experience_id");--> statement-breakpoint
CREATE INDEX "post_like_user_idx" ON "post_like" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "favorite_experience_idx" ON "favorite" USING btree ("experience_id");--> statement-breakpoint
CREATE INDEX "notification_user_created_idx" ON "notification" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "notification_user_unread_idx" ON "notification" USING btree ("user_id") WHERE "notification"."read_at" IS NULL;--> statement-breakpoint
CREATE INDEX "reminder_due_idx" ON "reminder" USING btree ("scheduled_for") WHERE "reminder"."sent_at" IS NULL;--> statement-breakpoint
CREATE INDEX "admin_audit_log_actor_created_idx" ON "admin_audit_log" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "admin_audit_log_target_idx" ON "admin_audit_log" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "admin_audit_log_created_idx" ON "admin_audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "report_status_created_idx" ON "report" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "report_target_status_idx" ON "report" USING btree ("target_type","target_id","status");--> statement-breakpoint
CREATE INDEX "report_reporter_status_idx" ON "report" USING btree ("reporter_id","status");--> statement-breakpoint
CREATE INDEX "upload_owner_status_idx" ON "upload" USING btree ("owner_id","status");--> statement-breakpoint
CREATE INDEX "upload_status_created_idx" ON "upload" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "upload_attached_idx" ON "upload" USING btree ("attached_to_type","attached_to_id");--> statement-breakpoint
-- Hand-written: money_movement is an append-only ledger.
CREATE FUNCTION "money_movement_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'money_movement rows are immutable (% blocked)', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "money_movement_no_update_delete" BEFORE UPDATE OR DELETE ON "money_movement" FOR EACH ROW EXECUTE FUNCTION "money_movement_immutable"();
