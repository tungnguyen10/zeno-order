import { sql } from 'drizzle-orm'
import { bigint, boolean, check, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { FULFILLMENT_TYPES, ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from '../../../shared/enums'
import type { OrderItemOptionSnapshot } from '../../../shared/types/order'
import { deliveryZones, products, storeTables } from './catalog'
import { customers } from './customers'
import { stores, timestamps, userProfiles } from './identity'

export const fulfillmentType = pgEnum('fulfillment_type', FULFILLMENT_TYPES)
export const orderStatus = pgEnum('order_status', ORDER_STATUSES)
export const paymentMethod = pgEnum('payment_method', PAYMENT_METHODS)
export const paymentStatus = pgEnum('payment_status', PAYMENT_STATUSES)

const vnd = (name: string) => bigint(name, { mode: 'number' }).notNull()

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  publicCode: text('public_code').notNull(),
  // Ngày đặt theo giờ Việt Nam, số thứ tự trong ngày của cửa hàng, và số đầy đủ (shared/order-number.ts):
  // `{MÃ_CỬA_HÀNG}-YYMMDD-NNNN` khi cửa hàng có mã, `YYMMDD-NNNN` khi chưa có. Số đã cấp không bao giờ được ghi lại.
  orderDate: date('order_date', { mode: 'string' }).notNull(),
  dailyNumber: integer('daily_number').notNull(),
  orderNumber: text('order_number').notNull(),
  guestTokenHash: text('guest_token_hash').notNull(),
  guestTokenEncrypted: text('guest_token_encrypted').notNull(),
  fulfillmentType: fulfillmentType('fulfillment_type').notNull(),
  tableId: uuid('table_id'),
  tableLabel: text('table_label'),
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'),
  // Tên khách đã chuẩn hóa để tìm kiếm không phân biệt dấu/hoa thường (`customerNameSearch`).
  customerNameSearch: text('customer_name_search'),
  // Null khi đơn không có SĐT (thường là đơn tại bàn).
  customerId: uuid('customer_id'),
  // Lần gần nhất nhân viên bấm "Gọi lại số"; màn gọi số đọc qua polling.
  lastCalledAt: timestamp('last_called_at', { withTimezone: true }),
  deliveryZoneId: uuid('delivery_zone_id'),
  deliveryZoneName: text('delivery_zone_name'),
  deliveryWardCode: text('delivery_ward_code'),
  deliveryWardName: text('delivery_ward_name'),
  addressSnapshot: text('address_snapshot'),
  notes: text('notes'),
  subtotalVnd: vnd('subtotal_vnd'),
  deliveryFeeVnd: vnd('delivery_fee_vnd'),
  totalVnd: vnd('total_vnd'),
  status: orderStatus('status').notNull(),
  paymentMethod: paymentMethod('payment_method').notNull(),
  paymentStatus: paymentStatus('payment_status').notNull(),
  idempotencyKey: uuid('idempotency_key').notNull(),
  latePayment: boolean('late_payment').notNull().default(false),
  ...timestamps,
}, t => [
  unique('orders_guest_token_hash_uq').on(t.guestTokenHash),
  unique('orders_store_idem_uq').on(t.storeId, t.idempotencyKey),
  unique('orders_store_public_code_uq').on(t.storeId, t.publicCode),
  unique('orders_store_id_id_uq').on(t.storeId, t.id),
  unique('orders_store_order_number_uq').on(t.storeId, t.orderNumber),
  unique('orders_store_daily_uq').on(t.storeId, t.orderDate, t.dailyNumber),
  foreignKey({ name: 'orders_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  foreignKey({ name: 'orders_table_fk', columns: [t.storeId, t.tableId], foreignColumns: [storeTables.storeId, storeTables.id] }),
  // Không có ON DELETE: với khóa ghép, SET NULL sẽ xóa luôn org_id. Xóa khách sẽ làm qua service ẩn danh hóa.
  foreignKey({ name: 'orders_customer_fk', columns: [t.orgId, t.customerId], foreignColumns: [customers.orgId, customers.id] }),
  foreignKey({ name: 'orders_zone_fk', columns: [t.storeId, t.deliveryZoneId], foreignColumns: [deliveryZones.storeId, deliveryZones.id] }),
  check('orders_daily_number_check', sql`${t.dailyNumber} >= 1`),
  check('orders_order_number_format_check', sql`${t.orderNumber} ~ '^([A-Z][A-Z0-9]{1,5}-)?[0-9]{6}-[0-9]{4,}$'`),
  // Số có mã cửa hàng là duy nhất trong cả tổ chức. Số không mã của hai cửa hàng có thể trùng nhau nên nằm ngoài index.
  uniqueIndex('orders_org_order_number_uq').on(t.orgId, t.orderNumber).where(sql`${t.orderNumber} ~ '^[A-Z]'`),
  check('orders_money_check', sql`${t.subtotalVnd} >= 0 and ${t.deliveryFeeVnd} >= 0 and ${t.totalVnd} = ${t.subtotalVnd} + ${t.deliveryFeeVnd}`),
  index('orders_board_idx').on(t.storeId, t.status, t.createdAt.desc()),
  index('orders_customer_idx').on(t.storeId, t.customerId, t.createdAt.desc()),
  index('orders_phone_idx').on(t.storeId, t.customerPhone),
])

/**
 * Bộ đếm số thứ tự theo (cửa hàng, ngày Việt Nam). Chỉ tăng trong transaction tạo đơn (services/ordering/daily-number.ts):
 * dòng đếm bị khóa đến lúc commit nên không trùng số, và transaction lỗi thì số được hoàn lại.
 */
export const storeDailyCounters = pgTable('store_daily_counters', {
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  orderDate: date('order_date', { mode: 'string' }).notNull(),
  lastNumber: integer('last_number').notNull(),
}, t => [
  primaryKey({ name: 'store_daily_counters_pk', columns: [t.storeId, t.orderDate] }),
  foreignKey({ name: 'store_daily_counters_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  check('store_daily_counters_last_number_check', sql`${t.lastNumber} >= 1`),
])

export const orderItems = pgTable('order_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  orderId: uuid('order_id').notNull(),
  // Nullable per PRD §6; the FK has no ON DELETE action because catalog rows are only ever soft-disabled.
  productId: uuid('product_id'),
  position: integer('position').notNull(),
  nameSnapshot: text('name_snapshot').notNull(),
  optionsSnapshotJson: jsonb('options_snapshot_json').$type<OrderItemOptionSnapshot[]>().notNull().default([]),
  qty: integer('qty').notNull(),
  unitPriceVnd: vnd('unit_price_vnd'),
  lineTotalVnd: vnd('line_total_vnd'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  unique('order_items_store_id_id_uq').on(t.storeId, t.id),
  foreignKey({ name: 'order_items_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  foreignKey({ name: 'order_items_order_fk', columns: [t.storeId, t.orderId], foreignColumns: [orders.storeId, orders.id] }).onDelete('cascade'),
  foreignKey({ name: 'order_items_product_fk', columns: [t.storeId, t.productId], foreignColumns: [products.storeId, products.id] }),
  // Mã ly (`0042-3`) được suy ra từ thứ tự dòng món, nên thứ tự phải duy nhất trong một đơn.
  unique('order_items_order_position_uq').on(t.orderId, t.position),
  check('order_items_qty_check', sql`${t.qty} between 1 and 50`),
  check('order_items_money_check', sql`${t.unitPriceVnd} >= 0 and ${t.lineTotalVnd} = ${t.unitPriceVnd} * ${t.qty}`),
  index('order_items_order_idx').on(t.storeId, t.orderId, t.position),
])

/**
 * Ly đã xong khi bếp tick từng ly. Mỗi dòng là một ly đã xong; bỏ tick là xóa dòng. Ly đánh số `1..N` trên cả đơn
 * theo `order_items.position` rồi theo số lượng (`expandCups`). Đơn ở READY/DELIVERING/COMPLETED được coi là mọi ly
 * đã xong dù không có dòng nào, nên bảng không cần backfill.
 */
export const orderCupProgress = pgTable('order_cup_progress', {
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  orderId: uuid('order_id').notNull(),
  cupNo: integer('cup_no').notNull(),
  orderItemId: uuid('order_item_id').notNull(),
  doneAt: timestamp('done_at', { withTimezone: true }).notNull().defaultNow(),
  // Không FK, giống `order_events.actor_user_id` không chặn việc xóa user.
  doneBy: text('done_by'),
}, t => [
  primaryKey({ name: 'order_cup_progress_pk', columns: [t.orderId, t.cupNo] }),
  foreignKey({ name: 'order_cup_progress_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  foreignKey({ name: 'order_cup_progress_order_fk', columns: [t.storeId, t.orderId], foreignColumns: [orders.storeId, orders.id] }).onDelete('cascade'),
  foreignKey({ name: 'order_cup_progress_item_fk', columns: [t.storeId, t.orderItemId], foreignColumns: [orderItems.storeId, orderItems.id] }).onDelete('cascade'),
  check('order_cup_progress_cup_no_check', sql`${t.cupNo} >= 1`),
])

export const orderEvents = pgTable('order_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull(),
  storeId: uuid('store_id').notNull(),
  orderId: uuid('order_id').notNull(),
  actorUserId: text('actor_user_id').references(() => userProfiles.userId),
  // Plain text so later PRs can add event types without a migration.
  eventType: text('event_type').notNull(),
  fromState: text('from_state'),
  toState: text('to_state'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  unique('order_events_store_id_id_uq').on(t.storeId, t.id),
  foreignKey({ name: 'order_events_store_fk', columns: [t.orgId, t.storeId], foreignColumns: [stores.orgId, stores.id] }).onDelete('cascade'),
  foreignKey({ name: 'order_events_order_fk', columns: [t.storeId, t.orderId], foreignColumns: [orders.storeId, orders.id] }).onDelete('cascade'),
  index('order_events_order_idx').on(t.storeId, t.orderId, t.createdAt),
])

// Infrastructure table, deliberately not tenant-scoped: keys are opaque "<scope>:<store>:<ip-hash>" strings.
export const rateLimits = pgTable('rate_limits', {
  key: text('key').notNull(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  count: integer('count').notNull().default(0),
}, t => [
  primaryKey({ name: 'rate_limits_pk', columns: [t.key, t.windowStart] }),
])
