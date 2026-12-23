import { foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { stores, timestamps, userProfiles } from './identity'

/** Màn hình chỉ xem mở bằng link riêng, không cần đăng nhập: TV bếp, hoặc TV bảng món cho khách trong quán. */
export const displayKind = pgEnum('display_kind', ['KITCHEN', 'MENU'])

/**
 * Link riêng cho TV của một cửa hàng. Chỉ lưu băm của mã (như mã QR bàn): link hiện một lần lúc tạo, mất thì tạo link
 * mới. Thu hồi = đặt `revoked_at`, TV đang mở link đó thôi hiện dữ liệu ở lần cập nhật kế tiếp.
 */
export const displayLinks = pgTable('display_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  kind: displayKind('kind').notNull(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull(),
  createdBy: text('created_by').references(() => userProfiles.userId),
  // Lần gần nhất một TV mở link (ghi thưa, vài phút một lần): chủ quán biết link nào còn dùng.
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  ...timestamps,
}, t => [
  unique('display_links_token_hash_uq').on(t.tokenHash),
  foreignKey({ name: 'display_links_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  index('display_links_store_idx').on(t.storeId, t.createdAt),
])
