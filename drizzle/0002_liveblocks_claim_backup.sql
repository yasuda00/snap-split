ALTER TABLE "rooms" ADD COLUMN "claims_backup" jsonb;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "claims_backed_up_at" timestamp with time zone;