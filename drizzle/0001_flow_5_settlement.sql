CREATE TABLE "room_guests" (
	"room_id" uuid NOT NULL,
	"guest_id" text NOT NULL,
	"payment_token_hash" varchar(64) NOT NULL,
	CONSTRAINT "room_guests_room_id_guest_id_pk" PRIMARY KEY("room_id","guest_id")
);
--> statement-breakpoint
ALTER TABLE "participant_shares" ALTER COLUMN "subtotal_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "participant_shares" ALTER COLUMN "extra_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "participant_shares" ALTER COLUMN "total_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "nickname" text DEFAULT 'Guest' NOT NULL;--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "lines" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "payment_cents" bigint;--> statement-breakpoint
ALTER TABLE "participant_shares" ADD COLUMN "paid" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "room_guests" ADD CONSTRAINT "room_guests_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;