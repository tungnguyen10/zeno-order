-- Giai đoạn 2, rev 8–13 (plan 2026-12-14-zeno-phase2-order-number-call-screen.md, phần E1 + F1).
-- stores.code: chủ quán tự nhập, không backfill; số đơn đã cấp không ghi lại, nên CHECK nhận cả `YYMMDD-NNNN` và `{MÃ}-YYMMDD-NNNN`.
-- order_cup_progress: mỗi dòng là một ly bếp đã tick xong; đơn READY trở đi coi như mọi ly đã xong, nên không backfill.
-- order_items_order_position_uq: mã ly suy ra từ thứ tự dòng món; nếu dữ liệu có thứ tự trùng thì lệnh ADD CONSTRAINT dừng migration.
CREATE TABLE "order_cup_progress" (
	"org_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"cup_no" integer NOT NULL,
	"order_item_id" uuid NOT NULL,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_by" text,
	CONSTRAINT "order_cup_progress_pk" PRIMARY KEY("order_id","cup_no"),
	CONSTRAINT "order_cup_progress_cup_no_check" CHECK ("order_cup_progress"."cup_no" >= 1)
);
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_order_number_format_check";--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "order_cup_progress" ADD CONSTRAINT "order_cup_progress_store_fk" FOREIGN KEY ("org_id","store_id") REFERENCES "public"."stores"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_cup_progress" ADD CONSTRAINT "order_cup_progress_order_fk" FOREIGN KEY ("store_id","order_id") REFERENCES "public"."orders"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_cup_progress" ADD CONSTRAINT "order_cup_progress_item_fk" FOREIGN KEY ("store_id","order_item_id") REFERENCES "public"."order_items"("store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_org_order_number_uq" ON "orders" USING btree ("org_id","order_number") WHERE "orders"."order_number" ~ '^[A-Z]';--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_org_code_uq" UNIQUE("org_id","code");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_position_uq" UNIQUE("order_id","position");--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_code_format_check" CHECK ("stores"."code" is null or "stores"."code" ~ '^[A-Z][A-Z0-9]{1,5}$');--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_order_number_format_check" CHECK ("orders"."order_number" ~ '^([A-Z][A-Z0-9]{1,5}-)?[0-9]{6}-[0-9]{4,}$');