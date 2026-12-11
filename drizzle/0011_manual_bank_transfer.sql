ALTER TABLE "store_members" ADD COLUMN "can_confirm_transfers" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "manual_transfer_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "transfer_reported_at" timestamp with time zone;