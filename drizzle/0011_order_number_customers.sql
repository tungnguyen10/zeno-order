CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"name" text,
	"first_order_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_org_phone_uq" UNIQUE("org_id","phone"),
	CONSTRAINT "customers_org_id_id_uq" UNIQUE("org_id","id"),
	CONSTRAINT "customers_phone_check" CHECK ("customers"."phone" ~ '^0[0-9]{9}$')
);
--> statement-breakpoint
CREATE TABLE "store_daily_counters" (
	"org_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_date" date NOT NULL,
	"last_number" integer NOT NULL,
	CONSTRAINT "store_daily_counters_pk" PRIMARY KEY("store_id","order_date"),
	CONSTRAINT "store_daily_counters_last_number_check" CHECK ("store_daily_counters"."last_number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "order_date" date;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "daily_number" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "order_number" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_name_search" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "last_called_at" timestamp with time zone;--> statement-breakpoint
-- Điền số đơn cho đơn cũ: thứ tự theo created_at trong từng (cửa hàng, ngày giờ Việt Nam).
UPDATE "orders" AS o SET "order_date" = n.d, "daily_number" = n.k, "order_number" = to_char(n.d, 'YYMMDD') || '-' || lpad(n.k::text, 4, '0')
FROM (
	SELECT "id", ("created_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS d,
		row_number() OVER (PARTITION BY "store_id", ("created_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date ORDER BY "created_at", "id")::integer AS k
	FROM "orders"
) AS n
WHERE o."id" = n."id";--> statement-breakpoint
-- Bộ đếm tiếp tục sau số lớn nhất đã cấp, để đơn mới trong cùng ngày không trùng số.
INSERT INTO "store_daily_counters" ("org_id", "store_id", "order_date", "last_number")
SELECT "org_id", "store_id", "order_date", max("daily_number") FROM "orders" GROUP BY "org_id", "store_id", "order_date";--> statement-breakpoint
-- Khách theo (tổ chức, SĐT); tên lấy từ đơn gần nhất có tên. Checkout luôn lưu SĐT đã chuẩn hóa; lọc lại cho chắc.
INSERT INTO "customers" ("org_id", "phone", "name", "first_order_at")
SELECT p."org_id", p."customer_phone",
	(SELECT nullif(btrim(x."customer_name"), '') FROM "orders" AS x
		WHERE x."org_id" = p."org_id" AND x."customer_phone" = p."customer_phone" AND nullif(btrim(x."customer_name"), '') IS NOT NULL
		ORDER BY x."created_at" DESC, x."id" DESC LIMIT 1),
	p.first_at
FROM (
	SELECT "org_id", "customer_phone", min("created_at") AS first_at FROM "orders"
	WHERE "customer_phone" ~ '^0[0-9]{9}$' GROUP BY "org_id", "customer_phone"
) AS p;--> statement-breakpoint
UPDATE "orders" AS o SET "customer_id" = c."id" FROM "customers" AS c
WHERE c."org_id" = o."org_id" AND c."phone" = o."customer_phone";--> statement-breakpoint
-- Tên tìm kiếm: cùng kết quả với customerNameSearch() (shared/order-number.ts): NFC, bỏ dấu tiếng Việt, chữ thường, gộp khoảng trắng.
UPDATE "orders" SET "customer_name_search" = nullif(btrim(regexp_replace(lower(translate(normalize("customer_name", NFC),
	'áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴ',
	'aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyAAAAAAAAAAAAAAAAADEEEEEEEEEEEIIIIIOOOOOOOOOOOOOOOOOUUUUUUUUUUUYYYYY')), '\s+', ' ', 'g')), '')
WHERE "customer_name" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "order_date" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "daily_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "order_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_daily_counters" ADD CONSTRAINT "store_daily_counters_store_fk" FOREIGN KEY ("org_id","store_id") REFERENCES "public"."stores"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_fk" FOREIGN KEY ("org_id","customer_id") REFERENCES "public"."customers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("store_id","customer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_phone_idx" ON "orders" USING btree ("store_id","customer_phone");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_store_order_number_uq" UNIQUE("store_id","order_number");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_store_daily_uq" UNIQUE("store_id","order_date","daily_number");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_daily_number_check" CHECK ("orders"."daily_number" >= 1);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_order_number_format_check" CHECK ("orders"."order_number" ~ '^[0-9]{6}-[0-9]{4,}$');