import { and, asc, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm'
import type { OrderStatus, PaymentStatus } from '#shared/enums'
import type { OrderEventType } from '#shared/order-flow'
import type { DbOrTx } from '../db/client'
import { customers, orderEvents, orderItems, orderPayments, orders, userProfiles } from '../db/schema'

export interface OrderScope {
  orgId: string
  storeId: string
}

export interface OrderCursor {
  createdAt: string
  id: string
}

export type OrderRow = typeof orders.$inferSelect

const inScope = (scope: OrderScope) => and(eq(orders.orgId, scope.orgId), eq(orders.storeId, scope.storeId))
const ACTIVE_STATUSES: OrderStatus[] = ['AWAITING_PAYMENT', 'NEW', 'PREPARING', 'READY', 'DELIVERING']

export async function listOrders(
  db: DbOrTx,
  scope: OrderScope,
  opts: { statuses: readonly OrderStatus[], direction: 'asc' | 'desc', limit: number, cursor?: OrderCursor },
) {
  const { cursor, direction } = opts
  // Row-value so sánh khớp đúng thứ tự (created_at, id), không bỏ sót đơn cùng created_at.
  const keyset = cursor
    ? direction === 'asc'
      ? sql`(${orders.createdAt}, ${orders.id}) > (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
      : sql`(${orders.createdAt}, ${orders.id}) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
    : undefined
  const ordering = direction === 'asc' ? [asc(orders.createdAt), asc(orders.id)] : [desc(orders.createdAt), desc(orders.id)]
  return db
    .select({
      order: orders,
      // ::text giữ đủ micro giây; Date của JS chỉ có mili giây nên không dùng làm cursor.
      createdAtCursor: sql<string>`${orders.createdAt}::text`,
    })
    .from(orders)
    .where(and(inScope(scope), inArray(orders.status, [...opts.statuses]), keyset))
    .orderBy(...ordering)
    .limit(opts.limit + 1)
}

export async function countByStatus(db: DbOrTx, scope: OrderScope): Promise<Partial<Record<OrderStatus, number>>> {
  const rows = await db
    .select({ status: orders.status, count: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(inScope(scope), inArray(orders.status, ACTIVE_STATUSES)))
    .groupBy(orders.status)
  return Object.fromEntries(rows.map(row => [row.status, row.count]))
}

/**
 * ID các đơn ở `statuses` tạo từ `since`, **mới nhất trước**: dùng để phát hiện đơn vừa vào một trạng thái (báo đơn mới,
 * tự in). Lấy cũ nhất trước thì khi tồn hơn `limit` đơn bị bỏ quên, đơn mới không bao giờ lọt vào danh sách.
 * `newestBy: 'updatedAt'` xếp theo lần đổi gần nhất (gần với lúc vào trạng thái), cho trạng thái mà đơn đặt từ lâu vẫn
 * có thể vừa mới vào, như đã xong khi quán tồn nhiều đơn xong chưa đóng.
 */
export async function listStatusIds(
  db: DbOrTx,
  scope: OrderScope,
  statuses: readonly OrderStatus[],
  opts: { since: Date, limit: number, newestBy?: 'createdAt' | 'updatedAt' },
): Promise<string[]> {
  const key = opts.newestBy === 'updatedAt' ? orders.updatedAt : orders.createdAt
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(inScope(scope), inArray(orders.status, [...statuses]), gte(orders.createdAt, opts.since)))
    .orderBy(desc(key), desc(orders.id))
    .limit(opts.limit)
  return rows.map(row => row.id)
}

/**
 * Đơn khách vừa tự hủy (để bếp bỏ phiếu đã in). Khách chỉ hủy được đơn NEW/AWAITING_PAYMENT, tức đơn tạo
 * trong vòng 24 giờ, nên lọc trước theo orders_board_idx rồi mới join sự kiện.
 */
export async function listRecentGuestCancels(db: DbOrTx, scope: OrderScope, since: Date, limit: number) {
  return db
    .select({ id: orders.id, publicCode: orders.publicCode, dailyNumber: orders.dailyNumber, at: orderEvents.createdAt })
    .from(orders)
    .innerJoin(orderEvents, and(eq(orderEvents.storeId, orders.storeId), eq(orderEvents.orderId, orders.id)))
    .where(and(
      inScope(scope),
      eq(orders.status, 'CANCELLED'),
      sql`${orders.createdAt} > ${new Date(since.getTime() - 86_400_000).toISOString()}::timestamptz`,
      eq(orderEvents.eventType, 'CANCELLED'),
      sql`${orderEvents.metadata}->>'by' = 'GUEST'`,
      sql`${orderEvents.createdAt} > ${since.toISOString()}::timestamptz`,
    ))
    .orderBy(desc(orderEvents.createdAt))
    .limit(limit)
}

/** Số đơn đang mở theo từng bàn (một truy vấn gộp cho cả trang). */
export async function countOpenOrdersByTable(db: DbOrTx, scope: OrderScope, tableIds: string[], statuses: readonly OrderStatus[]) {
  if (tableIds.length === 0) return new Map<string, number>()
  const rows = await db
    .select({ tableId: orders.tableId, n: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(inScope(scope), inArray(orders.tableId, tableIds), inArray(orders.status, [...statuses])))
    .groupBy(orders.tableId)
  return new Map(rows.flatMap(row => (row.tableId ? [[row.tableId, row.n] as const] : [])))
}

/** Số lần khách tự hủy kể từ `since`, theo SĐT (một truy vấn gộp cho cả trang). */
export async function countGuestCancelsByPhone(db: DbOrTx, scope: OrderScope, phones: string[], since: Date) {
  if (phones.length === 0) return new Map<string, number>()
  const rows = await db
    .select({ phone: orders.customerPhone, n: sql<number>`count(*)::int` })
    .from(orders)
    .innerJoin(orderEvents, and(eq(orderEvents.storeId, orders.storeId), eq(orderEvents.orderId, orders.id)))
    .where(and(
      inScope(scope),
      inArray(orders.customerPhone, phones),
      eq(orders.status, 'CANCELLED'),
      // Lọc đơn theo thời gian tạo trước để dùng orders_board_idx, rồi mới nhìn sự kiện.
      sql`${orders.createdAt} > ${new Date(since.getTime() - 86_400_000).toISOString()}::timestamptz`,
      eq(orderEvents.eventType, 'CANCELLED'),
      sql`${orderEvents.metadata}->>'by' = 'GUEST'`,
      sql`${orderEvents.createdAt} >= ${since.toISOString()}::timestamptz`,
    ))
    .groupBy(orders.customerPhone)
  return new Map(rows.flatMap(row => (row.phone ? [[row.phone, row.n] as const] : [])))
}

export async function listItems(db: DbOrTx, scope: OrderScope, orderIds: string[]) {
  if (orderIds.length === 0) return []
  return db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.orgId, scope.orgId), eq(orderItems.storeId, scope.storeId), inArray(orderItems.orderId, orderIds)))
    .orderBy(asc(orderItems.position), asc(orderItems.id))
}

export async function findBoardRow(db: DbOrTx, scope: OrderScope, orderId: string) {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(inScope(scope), eq(orders.id, orderId)))
    .limit(1)
  return row ?? null
}

export async function listEvents(db: DbOrTx, scope: OrderScope, orderId: string) {
  return db
    .select({
      id: orderEvents.id,
      eventType: orderEvents.eventType,
      fromState: orderEvents.fromState,
      toState: orderEvents.toState,
      metadata: orderEvents.metadata,
      createdAt: orderEvents.createdAt,
      actorName: userProfiles.displayName,
      actorEmail: userProfiles.email,
    })
    .from(orderEvents)
    .leftJoin(userProfiles, eq(userProfiles.userId, orderEvents.actorUserId))
    .where(and(eq(orderEvents.orgId, scope.orgId), eq(orderEvents.storeId, scope.storeId), eq(orderEvents.orderId, orderId)))
    .orderBy(asc(orderEvents.createdAt), asc(orderEvents.id))
}

/** Sự kiện mới nhất chuyển sang CANCELLED của từng đơn (một truy vấn gộp), để suy ra ai đã hủy. */
export async function listLatestCancelEvents(db: DbOrTx, scope: OrderScope, orderIds: string[]) {
  if (orderIds.length === 0) return new Map<string, { eventType: string, metadata: unknown }>()
  const rows = await db
    .selectDistinctOn([orderEvents.orderId], { orderId: orderEvents.orderId, eventType: orderEvents.eventType, metadata: orderEvents.metadata })
    .from(orderEvents)
    .where(and(
      eq(orderEvents.orgId, scope.orgId),
      eq(orderEvents.storeId, scope.storeId),
      inArray(orderEvents.orderId, orderIds),
      eq(orderEvents.toState, 'CANCELLED'),
    ))
    .orderBy(orderEvents.orderId, desc(orderEvents.createdAt), desc(orderEvents.id))
  return new Map(rows.map(row => [row.orderId, { eventType: row.eventType, metadata: row.metadata }]))
}

/** Lần gần nhất mỗi đơn sang READY (bếp báo xong), cho cột "Xong" của màn bếp. Một truy vấn gộp cho cả trang. */
export async function listLatestReadyAt(db: DbOrTx, scope: OrderScope, orderIds: string[]): Promise<Map<string, Date>> {
  if (orderIds.length === 0) return new Map()
  const rows = await db
    .selectDistinctOn([orderEvents.orderId], { orderId: orderEvents.orderId, at: orderEvents.createdAt })
    .from(orderEvents)
    .where(and(
      eq(orderEvents.orgId, scope.orgId),
      eq(orderEvents.storeId, scope.storeId),
      inArray(orderEvents.orderId, orderIds),
      eq(orderEvents.toState, 'READY'),
    ))
    .orderBy(orderEvents.orderId, desc(orderEvents.createdAt), desc(orderEvents.id))
  return new Map(rows.map(row => [row.orderId, row.at]))
}

/** Điều kiện tìm lịch sử đơn đã được phân loại sẵn (`parseOrderQuery`); mọi giá trị đều qua tham số, không ghép chuỗi. */
export type OrderSearchFilter =
  /** Số có mã cửa hàng: khớp nguyên chuỗi, nên mã của cửa hàng khác không ra kết quả. */
  | { kind: 'order_number', orderNumber: string }
  /** Số không mã: khớp ngày + số trong ngày, nên ra cả đơn cũ (chưa có mã) lẫn đơn mang mã của cửa hàng này. */
  | { kind: 'order_date_number', orderDate: string, dailyNumber: number }
  | { kind: 'digits4', dailyNumber: number, phoneSuffix: string, today: string }
  | { kind: 'phone', phone: string }
  | { kind: 'phone_suffix', digits: string }
  | { kind: 'name', patterns: string[] }

export async function searchOrders(db: DbOrTx, scope: OrderScope, filter: OrderSearchFilter, limit: number): Promise<OrderRow[]> {
  const base = db.select().from(orders)
  const newestFirst = [desc(orders.createdAt), desc(orders.id)]
  switch (filter.kind) {
    case 'order_number':
      return base.where(and(inScope(scope), eq(orders.orderNumber, filter.orderNumber))).limit(limit)
    case 'order_date_number':
      return base
        .where(and(inScope(scope), eq(orders.orderDate, filter.orderDate), eq(orders.dailyNumber, filter.dailyNumber)))
        .limit(limit)
    case 'phone':
      return base.where(and(inScope(scope), eq(orders.customerPhone, filter.phone))).orderBy(...newestFirst).limit(limit)
    case 'phone_suffix':
      return base.where(and(inScope(scope), sql`${orders.customerPhone} like ${`%${filter.digits}`}`)).orderBy(...newestFirst).limit(limit)
    case 'digits4': {
      // Số gọi lặp lại mỗi ngày: khớp số gọi trước (đơn hôm nay lên đầu, rồi ngày gần nhất), khớp đuôi SĐT sau.
      const byNumber = eq(orders.dailyNumber, filter.dailyNumber)
      return base
        .where(and(inScope(scope), sql`(${byNumber} or ${orders.customerPhone} like ${`%${filter.phoneSuffix}`})`))
        .orderBy(
          sql`case when ${byNumber} then 0 else 1 end`,
          sql`case when ${orders.orderDate} = ${filter.today}::date then 0 else 1 end`,
          desc(orders.orderDate),
          ...newestFirst,
        )
        .limit(limit)
    }
    case 'name': {
      const words = filter.patterns.map(pattern => sql`${orders.customerNameSearch} like ${pattern} escape '\\'`)
      return base.where(and(inScope(scope), ...words)).orderBy(...newestFirst).limit(limit)
    }
  }
}

/**
 * Thẻ khách trong chi tiết đơn: thông tin khách (theo tổ chức) và số liệu CHỈ tính đơn của cửa hàng này.
 * Một truy vấn gộp theo orders_customer_idx.
 */
export async function findCustomerSummary(db: DbOrTx, scope: OrderScope, customerId: string) {
  const [row] = await db
    .select({
      id: customers.id,
      name: customers.name,
      phone: customers.phone,
      orderCount: sql<number>`count(${orders.id}) filter (where ${orders.status} <> 'CANCELLED')::int`,
      completedCount: sql<number>`count(${orders.id}) filter (where ${orders.status} = 'COMPLETED')::int`,
      totalSpentVnd: sql<number>`coalesce(sum(${orders.totalVnd}) filter (where ${orders.status} = 'COMPLETED' and ${orders.paymentStatus} = 'PAID'), 0)`.mapWith(Number),
      firstOrderAt: sql<Date | null>`min(${orders.createdAt}) filter (where ${orders.status} <> 'CANCELLED')`.mapWith(orders.createdAt),
      lastOrderAt: sql<Date | null>`max(${orders.createdAt}) filter (where ${orders.status} <> 'CANCELLED')`.mapWith(orders.createdAt),
    })
    .from(customers)
    .leftJoin(orders, and(eq(orders.orgId, customers.orgId), eq(orders.storeId, scope.storeId), eq(orders.customerId, customers.id)))
    .where(and(eq(customers.orgId, scope.orgId), eq(customers.id, customerId)))
    .groupBy(customers.id)
  return row ?? null
}

export async function findPayment(db: DbOrTx, scope: OrderScope, orderId: string) {
  const [row] = await db
    .select()
    .from(orderPayments)
    .where(and(eq(orderPayments.orgId, scope.orgId), eq(orderPayments.storeId, scope.storeId), eq(orderPayments.orderId, orderId)))
    .limit(1)
  return row ?? null
}

export async function findOrderState(db: DbOrTx, scope: OrderScope, orderId: string) {
  const [row] = await db
    .select({
      id: orders.id,
      status: orders.status,
      fulfillmentType: orders.fulfillmentType,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      totalVnd: orders.totalVnd,
    })
    .from(orders)
    .where(and(inScope(scope), eq(orders.id, orderId)))
    .limit(1)
  return row ?? null
}

/**
 * Chuyển trạng thái có điều kiện: chỉ cập nhật nếu đơn vẫn ở `from` (và, nếu có, vẫn ở `onlyIfPaymentStatus`).
 * Trả null khi 0 dòng khớp, tức là người khác đã đổi đơn trước.
 */
export async function transitionOrder(
  db: DbOrTx,
  scope: OrderScope,
  orderId: string,
  change: { from: OrderStatus, to: OrderStatus, onlyIfPaymentStatus?: PaymentStatus, setPaymentStatus?: PaymentStatus },
) {
  const [row] = await db
    .update(orders)
    .set({ status: change.to, ...(change.setPaymentStatus ? { paymentStatus: change.setPaymentStatus } : {}) })
    .where(and(
      inScope(scope),
      eq(orders.id, orderId),
      eq(orders.status, change.from),
      change.onlyIfPaymentStatus ? eq(orders.paymentStatus, change.onlyIfPaymentStatus) : undefined,
    ))
    .returning({ id: orders.id, status: orders.status, paymentStatus: orders.paymentStatus })
  return row ?? null
}

/** Đặt `PAID` chỉ khi payment_status còn đúng giá trị mong đợi và đơn chưa bị hủy. */
export async function markOrderPaid(db: DbOrTx, scope: OrderScope, orderId: string, expected: PaymentStatus) {
  const [row] = await db
    .update(orders)
    .set({ paymentStatus: 'PAID' })
    .where(and(inScope(scope), eq(orders.id, orderId), eq(orders.paymentStatus, expected), ne(orders.status, 'CANCELLED')))
    .returning({ id: orders.id, status: orders.status, paymentStatus: orders.paymentStatus })
  return row ?? null
}

export async function insertOrderEvent(
  db: DbOrTx,
  scope: OrderScope,
  event: {
    orderId: string
    /** null = khách (qua guest token) hoặc hệ thống. */
    actorUserId: string | null
    eventType: OrderEventType
    fromState?: OrderStatus | null
    toState?: OrderStatus | null
    metadata?: Record<string, unknown>
  },
) {
  await db.insert(orderEvents).values({
    orgId: scope.orgId,
    storeId: scope.storeId,
    orderId: event.orderId,
    actorUserId: event.actorUserId,
    eventType: event.eventType,
    fromState: event.fromState ?? null,
    toState: event.toState ?? null,
    ...(event.metadata ? { metadata: event.metadata } : {}),
    // Giờ thực lúc ghi, không phải giờ bắt đầu transaction (`now()`): nhiều sự kiện trong cùng một transaction (tick ly
    // cuối của đơn 1 ly ghi NEW → PREPARING rồi PREPARING → READY) vẫn giữ đúng thứ tự trên dòng thời gian.
    createdAt: sql`clock_timestamp()`,
  })
}

export async function insertCashPayment(
  db: DbOrTx,
  scope: OrderScope,
  payment: { orderId: string, amountVnd: number, recordedBy: string, note: string | null },
) {
  await db.insert(orderPayments).values({
    orgId: scope.orgId,
    storeId: scope.storeId,
    orderId: payment.orderId,
    method: 'CASH',
    amountVnd: payment.amountVnd,
    recordedBy: payment.recordedBy,
    note: payment.note,
  })
}
