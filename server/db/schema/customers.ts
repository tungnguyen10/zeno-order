import { sql } from 'drizzle-orm'
import { check, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { organizations, timestamps } from './identity'

/**
 * Khách của quán, nhận diện theo SĐT đã chuẩn hóa (`0xxxxxxxxx`, xem shared/phone.ts). Thuộc tổ chức (dùng chung cho
 * các cửa hàng của tổ chức); số liệu hiển thị cho nhân viên luôn chỉ tính đơn của cửa hàng họ.
 * Dữ liệu chỉ dùng nội bộ trong quán, không dùng cho mục đích thương mại (plan Giai đoạn 2, Quyết định 8).
 */
export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  phone: text('phone').notNull(),
  // Tên khách nhập gần nhất; đơn không có tên không xóa tên cũ.
  name: text('name'),
  firstOrderAt: timestamp('first_order_at', { withTimezone: true }).notNull(),
  ...timestamps,
}, t => [
  unique('customers_org_phone_uq').on(t.orgId, t.phone),
  // Đích của FK ghép (org_id, customer_id) từ orders, để đơn không thể trỏ sang khách của tổ chức khác.
  unique('customers_org_id_id_uq').on(t.orgId, t.id),
  check('customers_phone_check', sql`${t.phone} ~ '^0[0-9]{9}$'`),
])
