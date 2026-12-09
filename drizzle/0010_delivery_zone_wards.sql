CREATE TABLE "delivery_zone_wards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"ward_code" text NOT NULL,
	"ward_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_zone_wards_store_ward_uq" UNIQUE("store_id","ward_code")
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_ward_code" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_ward_name" text;--> statement-breakpoint
ALTER TABLE "delivery_zone_wards" ADD CONSTRAINT "delivery_zone_wards_store_fk" FOREIGN KEY ("org_id","store_id") REFERENCES "public"."stores"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zone_wards" ADD CONSTRAINT "delivery_zone_wards_zone_fk" FOREIGN KEY ("store_id","zone_id") REFERENCES "public"."delivery_zones"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_zone_wards_zone_idx" ON "delivery_zone_wards" USING btree ("zone_id");