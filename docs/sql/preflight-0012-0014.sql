-- Kiểm tra CHỈ ĐỌC trước khi chạy migration 0012–0014 trên DB thật (đang ở 0010). Không ghi gì vào DB.
--
-- Cách chạy (sau khi đã backup DB):
--   psql "$DATABASE_URL" -X -A -t -f docs/sql/preflight-0012-0014.sql
-- hoặc dán vào SQL Editor của Neon Console, đúng project/branch production.
--
-- Đọc kết quả (một dòng JSON):
--   migrations_applied = 11 và last_migration_at = 1796811779172 (0010_delivery_zone_wards)
--     → DB đúng ở 0010. Khác thì DỪNG: DB không ở trạng thái đã diễn tập.
--     (Nếu ra migrations_applied = 14, last_migration_at = 1797925638156 và already_exists = 5
--      thì DB đã được nâng cấp rồi: không chạy migration lại.)
--   item_position_dup = 0   → khác 0 thì DỪNG: 0013 sẽ lỗi khi tạo UNIQUE(order_id, position).
--   already_exists    = 0   → khác 0 thì DỪNG: bảng/kiểu của 0012–0014 đã có sẵn.
--   phone_bad         chỉ để biết: các đơn này vẫn migrate được nhưng không gắn vào khách nào.
--   max_orders_one_store_one_day: số lớn nhất đơn của một quán trong một ngày (giờ VN).
--     Từ 10000 trở lên vẫn chạy được: số đơn sẽ dài hơn 4 chữ số, ví dụ 250901-10050.
--   orders, order_items, distinct_phones: để ước lượng khối lượng dữ liệu cần migrate.
SELECT json_build_object(
  'last_migration_at', (SELECT max(created_at) FROM drizzle.__drizzle_migrations),
  'migrations_applied', (SELECT count(*) FROM drizzle.__drizzle_migrations),
  'orders', (SELECT count(*) FROM orders),
  'order_items', (SELECT count(*) FROM order_items),
  'distinct_phones', (SELECT count(DISTINCT (org_id, customer_phone)) FROM orders WHERE customer_phone IS NOT NULL),
  'max_orders_one_store_one_day', (SELECT coalesce(max(c), 0) FROM (SELECT count(*) c FROM orders
      GROUP BY store_id, (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) x),
  'item_position_dup', (SELECT count(*) FROM (SELECT 1 FROM order_items GROUP BY order_id, position HAVING count(*) > 1) x),
  'phone_bad', (SELECT count(*) FROM orders WHERE customer_phone IS NOT NULL AND customer_phone !~ '^0[0-9]{9}$'),
  'already_exists', (SELECT count(*) FROM pg_class WHERE relname IN ('customers', 'store_daily_counters', 'order_cup_progress', 'display_links') AND relnamespace = 'public'::regnamespace)
    + (SELECT count(*) FROM pg_type WHERE typname = 'display_kind')
) AS preflight;
