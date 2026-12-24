import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { shortOrderNumber } from '#shared/order-number'
import {
  isTableRequestKind,
  TABLE_REQUEST_LABELS,
  TABLE_REQUEST_ORDER_MAX_AGE_MS,
  TABLE_REQUEST_WINDOW_MS,
  type TableRequestInput,
  type TableRequestKind,
} from '#shared/table-requests'
import type { GuestTableRequestResponse, TableRequestNotice } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx } from '../../db/client'
import { orderEvents, orders } from '../../db/schema'
import type { OrderScope } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { RATE_POLICIES } from '../../utils/rate-limit-policies'
import { hashToken } from '../../utils/tokens'
import { notifyStore } from '../push/notify'
import { consumeRateLimit } from './rate-limit'

// Same shape check as the public order view: anything else cannot match a token.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/
const notFound = () => new AppError('NOT_FOUND', 'Không tìm thấy đơn hàng')
const TABLE_REQUEST_LIMIT = 30

/**
 * Yêu cầu còn mở: sự kiện TABLE_REQUEST trong 30 phút gần nhất chưa có TABLE_REQUEST_DONE trỏ về nó.
 * Ghi vào `order_events` (cột event_type là text) nên không cần migration; truy vấn đi theo index (store_id, order_id, created_at).
 */
function openRequestFilter(scope: OrderScope, since: Date) {
  return and(
    eq(orderEvents.orgId, scope.orgId),
    eq(orderEvents.storeId, scope.storeId),
    eq(orderEvents.eventType, 'TABLE_REQUEST'),
    sql`${orderEvents.createdAt} > ${since.toISOString()}::timestamptz`,
    sql`not exists (select 1 from order_events d where d.store_id = ${orderEvents.storeId} and d.order_id = ${orderEvents.orderId}
      and d.event_type = 'TABLE_REQUEST_DONE' and d.metadata->>'requestId' = ${orderEvents.id}::text)`,
  )
}

/** Loại yêu cầu còn mở của từng đơn (cho trang theo dõi của khách). */
export async function openRequestKindsFor(db: DbOrTx, scope: OrderScope, orderId: string, now = new Date()): Promise<TableRequestKind[]> {
  const rows = await db
    .select({ kind: sql<string>`${orderEvents.metadata}->>'kind'` })
    .from(orderEvents)
    .where(and(openRequestFilter(scope, new Date(now.getTime() - TABLE_REQUEST_WINDOW_MS)), eq(orderEvents.orderId, orderId)))
  return [...new Set(rows.map(row => row.kind).filter(isTableRequestKind))]
}

/** Yêu cầu từ các bàn đang chờ nhân viên, mới nhất trước (cho bảng đơn và màn bếp). */
export async function listOpenTableRequests(db: DbOrTx, scope: OrderScope, now = new Date()): Promise<TableRequestNotice[]> {
  const rows = await db
    .select({
      id: orderEvents.id,
      orderId: orders.id,
      publicCode: orders.publicCode,
      dailyNumber: orders.dailyNumber,
      tableName: orders.tableLabel,
      kind: sql<string>`${orderEvents.metadata}->>'kind'`,
      at: orderEvents.createdAt,
    })
    .from(orders)
    .innerJoin(orderEvents, and(eq(orderEvents.storeId, orders.storeId), eq(orderEvents.orderId, orders.id)))
    // Lọc trước theo đơn tại bàn còn mới (chỉ những đơn này gửi được yêu cầu), rồi mới join sự kiện theo index của đơn.
    .where(and(
      eq(orders.orgId, scope.orgId),
      eq(orders.storeId, scope.storeId),
      eq(orders.fulfillmentType, 'DINE_IN'),
      sql`${orders.createdAt} > ${new Date(now.getTime() - TABLE_REQUEST_ORDER_MAX_AGE_MS - TABLE_REQUEST_WINDOW_MS).toISOString()}::timestamptz`,
      openRequestFilter(scope, new Date(now.getTime() - TABLE_REQUEST_WINDOW_MS)),
    ))
    .orderBy(desc(orderEvents.createdAt))
    .limit(TABLE_REQUEST_LIMIT)
  return rows.flatMap(row => isTableRequestKind(row.kind)
    ? [{ id: row.id, orderId: row.orderId, publicCode: row.publicCode, dailyNumber: row.dailyNumber, tableName: row.tableName, kind: row.kind, at: row.at.toISOString() }]
    : [])
}

/**
 * Khách tại bàn bấm "Gọi nhân viên" hoặc "Thanh toán" trên trang theo dõi đơn. Chỉ đơn tại bàn, chưa hủy, trong 12 giờ.
 * Bấm lại khi yêu cầu cùng loại còn mở thì không tạo thêm (trả về yêu cầu cũ), nên điện thoại nhân viên không bị réo liên tục.
 */
export async function createTableRequest(db: Db, token: string, input: TableRequestInput, now = new Date()): Promise<GuestTableRequestResponse> {
  if (!TOKEN_SHAPE.test(token)) throw notFound()
  const [order] = await db
    .select({
      id: orders.id,
      orgId: orders.orgId,
      storeId: orders.storeId,
      publicCode: orders.publicCode,
      dailyNumber: orders.dailyNumber,
      status: orders.status,
      fulfillmentType: orders.fulfillmentType,
      tableId: orders.tableId,
      tableLabel: orders.tableLabel,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.guestTokenHash, hashToken(token)))
    .limit(1)
  if (!order) throw notFound()
  if (order.fulfillmentType !== 'DINE_IN' || !order.tableId) {
    throw new AppError('MODE_DISABLED', 'Chỉ đơn gọi tại bàn mới gọi nhân viên được')
  }
  if (order.status === 'CANCELLED' || now.getTime() - order.createdAt.getTime() > TABLE_REQUEST_ORDER_MAX_AGE_MS) {
    throw new AppError('STATUS_CONFLICT', 'Đơn này đã đóng, vui lòng báo trực tiếp nhân viên', { currentStatus: order.status })
  }

  // Ngoài transaction để lượt bị từ chối vẫn được đếm.
  if (!(await consumeRateLimit(db, `table-request:${order.id}`, RATE_POLICIES.tableRequest))) {
    throw new AppError('RATE_LIMITED', 'Bạn đã gọi nhiều lần, nhân viên sẽ tới ngay')
  }

  const scope = { orgId: order.orgId, storeId: order.storeId }
  const created = await db.transaction(async (tx) => {
    // Khoá theo đơn để hai lần bấm cùng lúc không tạo hai yêu cầu.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`table-request:${order.id}`}, 0))`)
    const [open] = await tx
      .select({ at: orderEvents.createdAt })
      .from(orderEvents)
      .where(and(
        openRequestFilter(scope, new Date(now.getTime() - TABLE_REQUEST_WINDOW_MS)),
        eq(orderEvents.orderId, order.id),
        sql`${orderEvents.metadata}->>'kind' = ${input.kind}`,
      ))
      .limit(1)
    if (open) return { at: open.at, isNew: false }
    const [row] = await tx
      .insert(orderEvents)
      .values({ ...scope, orderId: order.id, actorUserId: null, eventType: 'TABLE_REQUEST', metadata: { kind: input.kind }, createdAt: sql`clock_timestamp()` })
      .returning({ at: orderEvents.createdAt })
    return { at: row!.at, isNew: true }
  })

  if (created.isNew) {
    const place = order.tableLabel ?? 'Khách tại bàn'
    await notifyStore(db, scope, {
      title: `${place} ${TABLE_REQUEST_LABELS[input.kind]}`,
      body: `Đơn ${shortOrderNumber(order.dailyNumber)}`,
      url: '/app/orders',
      tag: `table-request-${order.publicCode}-${input.kind}`,
    })
  }
  return { kind: input.kind, at: created.at.toISOString(), alreadyOpen: !created.isNew }
}

/** Nhân viên bấm "Xong" trên yêu cầu của bàn. Bấm lại (hai máy cùng bấm) không ghi thêm. */
export async function resolveTableRequest(db: Db, ctx: StoreContext, requestId: string): Promise<{ id: string, resolved: true }> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`table-request-done:${requestId}`}, 0))`)
    const [request] = await tx
      .select({ id: orderEvents.id, orderId: orderEvents.orderId })
      .from(orderEvents)
      .where(and(eq(orderEvents.orgId, scope.orgId), eq(orderEvents.storeId, scope.storeId), eq(orderEvents.id, requestId), eq(orderEvents.eventType, 'TABLE_REQUEST')))
      .limit(1)
    if (!request) throw new AppError('NOT_FOUND', 'Không tìm thấy yêu cầu')
    const [done] = await tx
      .select({ id: orderEvents.id })
      .from(orderEvents)
      .where(and(
        eq(orderEvents.storeId, scope.storeId),
        eq(orderEvents.orderId, request.orderId),
        eq(orderEvents.eventType, 'TABLE_REQUEST_DONE'),
        sql`${orderEvents.metadata}->>'requestId' = ${request.id}`,
      ))
      .limit(1)
    if (!done) {
      await tx.insert(orderEvents).values({
        ...scope,
        orderId: request.orderId,
        actorUserId: ctx.userId,
        eventType: 'TABLE_REQUEST_DONE',
        metadata: { requestId: request.id },
        createdAt: sql`clock_timestamp()`,
      })
    }
    return { id: request.id, resolved: true as const }
  })
}

/**
 * Đóng các yêu cầu "xin thanh toán" còn mở của các đơn vừa thu tiền (thu cả bàn), trong transaction của caller.
 * Cùng khoá với `resolveTableRequest`, nên hai người bấm cùng lúc không ghi hai lần "Xong".
 */
export async function closeOpenBillRequests(tx: DbOrTx, scope: OrderScope, orderIds: string[], actorUserId: string, now = new Date()): Promise<number> {
  if (orderIds.length === 0) return 0
  const open = await tx
    .select({ id: orderEvents.id, orderId: orderEvents.orderId })
    .from(orderEvents)
    .where(and(
      openRequestFilter(scope, new Date(now.getTime() - TABLE_REQUEST_WINDOW_MS)),
      inArray(orderEvents.orderId, orderIds),
      sql`${orderEvents.metadata}->>'kind' = 'BILL'`,
    ))
    .orderBy(orderEvents.id)
  let closed = 0
  for (const request of open) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`table-request-done:${request.id}`}, 0))`)
    const [done] = await tx
      .select({ id: orderEvents.id })
      .from(orderEvents)
      .where(and(
        eq(orderEvents.storeId, scope.storeId),
        eq(orderEvents.orderId, request.orderId),
        eq(orderEvents.eventType, 'TABLE_REQUEST_DONE'),
        sql`${orderEvents.metadata}->>'requestId' = ${request.id}`,
      ))
      .limit(1)
    if (done) continue
    await tx.insert(orderEvents).values({
      ...scope,
      orderId: request.orderId,
      actorUserId,
      eventType: 'TABLE_REQUEST_DONE',
      metadata: { requestId: request.id, via: 'TABLE_BILL' },
      createdAt: sql`clock_timestamp()`,
    })
    closed++
  }
  return closed
}
