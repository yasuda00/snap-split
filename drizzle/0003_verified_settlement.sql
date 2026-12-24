CREATE TYPE "public"."payment_status" AS ENUM('unpaid', 'paid');--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "status" "payment_status" DEFAULT 'unpaid' NOT NULL;--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "payment_ref_tail" varchar(4);--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "payment_ref_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "duitnow_emv_payload" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "duitnow_id_label" text;--> statement-breakpoint
ALTER TABLE "participant_shares" ADD CONSTRAINT "participant_shares_payment_ref_hash_unique" UNIQUE("payment_ref_hash");