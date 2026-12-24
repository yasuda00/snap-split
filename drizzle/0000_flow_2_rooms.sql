CREATE TYPE "public"."room_status" AS ENUM('open', 'settled');--> statement-breakpoint
CREATE TABLE "participant_shares" (
	"room_id" uuid NOT NULL,
	"guest_id" text NOT NULL,
	"subtotal_cents" integer NOT NULL,
	"extra_cents" integer NOT NULL,
	"total_cents" integer NOT NULL,
	CONSTRAINT "participant_shares_room_id_guest_id_pk" PRIMARY KEY("room_id","guest_id")
);
--> statement-breakpoint
CREATE TABLE "room_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_cents" integer NOT NULL,
	"sort_order" integer NOT NULL,
	CONSTRAINT "room_items_room_id_sort_order_unique" UNIQUE("room_id","sort_order")
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(6) NOT NULL,
	"merchant_name" text,
	"currency" varchar(3) NOT NULL,
	"tax_cents" integer NOT NULL,
	"service_charge_cents" integer NOT NULL,
	"discount_cents" integer NOT NULL,
	"rounding_cents" integer NOT NULL,
	"grand_total_cents" integer NOT NULL,
	"duitnow_qr_data_url" text,
	"host_token_hash" varchar(64) NOT NULL,
	"status" "room_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_slug_unique" UNIQUE("slug"),
	CONSTRAINT "rooms_slug_format" CHECK ("rooms"."slug" ~ '^[a-z0-9]{6}$')
);
--> statement-breakpoint
ALTER TABLE "participant_shares" ADD CONSTRAINT "participant_shares_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_items" ADD CONSTRAINT "room_items_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;