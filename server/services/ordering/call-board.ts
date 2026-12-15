import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { CallBoardResponse, CallItem } from '#shared/types/orders'
import { toVnDate } from '#shared/vn-date'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx } from '../../db/client'
import { orderEvents, orders } from '../../db/schema'
import { findOrderState, insertOrderEvent } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { RATE_POLICIES } from '../../utils/rate-limit-policies'
import { consumeRateLimit } from './rate-limit'

/**
 * Màn gọi số: đơn MANG ĐI của hôm nay (giờ VN) đang làm hoặc đã xong. Đơn tại bàn không gọi ở quầy (nhân viên mang ra
 * bàn), đơn giao hàng không chờ ở quán. Chỉ trả số và thời điểm, không có dữ liệu khách.
 */
export async function getCallBoard(db: DbOrTx, ctx: StoreContext, now = new Date()): Promise<CallBoardResponse> {
  // Lúc sang READY lấy từ sự kiện, không từ updated_at (cột này đổi cả khi đánh dấu đã thu tiền).
  // Viết tường minh có alias: trong truy vấn một bảng drizzle bỏ tên bảng khỏi cột, "id" sẽ bị hiểu là cột của order_events.
  const readyAt = sql<Date | null>`(
    select max(e.created_at) from order_events e
    where e.store_id = "orders"."store_id" and e.order_id = "orders"."id" and e.to_state = 'READY'
  )`.mapWith(orderEvents.createdAt)
  const rows = await db
    .select({ id: orders.id, status: orders.status, dailyNumber: orders.dailyNumber, lastCalledAt: orders.lastCalledAt, readyAt })
    .from(orders)
    .where(and(
      eq(orders.orgId, ctx.orgId),
      eq(orders.storeId, ctx.storeId),
      eq(orders.orderDate, toVnDate(now)),
      eq(orders.fulfillmentType, 'PICKUP'),
      inArray(orders.status, ['PREPARING', 'READY']),
    ))
    .orderBy(asc(orders.dailyNumber))

  const item = (row: typeof rows[number]): CallItem => ({
    id: row.id,
    dailyNumber: row.dailyNumber,
    readyAt: row.readyAt?.toISOString() ?? null,
    lastCalledAt: row.lastCalledAt?.toISOString() ?? null,
  })
  const ready = rows.filter(row => row.status === 'READY').map(item)
    .sort((a, b) => (b.readyAt ?? '').localeCompare(a.readyAt ?? '') || b.dailyNumber - a.dailyNumber)
  return {
    preparing: rows.filter(row => row.status === 'PREPARING').map(item),
    ready,
    serverTime: now.toISOString(),
  }
}

/**
 * "Gọi lại số": chỉ đơn MANG ĐI đang READY. Ghi `last_called_at` để màn gọi số (thường là thiết bị khác, quay ra phía
 * khách) phát chuông ở lượt polling kế tiếp, và ghi sự kiện CALLED vào lịch sử đơn. Giới hạn tần suất theo đơn.
 */
export async function callOrderNumber(db: Db, ctx: StoreContext, orderId: string): Promise<{ id: string, dailyNumber: number, lastCalledAt: string }> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const current = await findOrderState(db, scope, orderId)
  if (!current) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  if (current.fulfillmentType !== 'PICKUP' || current.status !== 'READY') {
    throw new AppError('STATUS_CONFLICT', 'Chỉ gọi lại số cho đơn mang đi đã xong món', {
      currentStatus: current.status,
      currentPaymentStatus: current.paymentStatus,
    })
  }
  // Ngoài transaction để lượt bị từ chối vẫn được đếm.
  if (!(await consumeRateLimit(db, `call:${orderId}`, RATE_POLICIES.callNumber))) {
    throw new AppError('RATE_LIMITED', 'Đã gọi số này nhiều lần, vui lòng đợi ít phút')
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(orders)
      .set({ lastCalledAt: sql`now()` })
      .where(and(
        eq(orders.orgId, scope.orgId),
        eq(orders.storeId, scope.storeId),
        eq(orders.id, orderId),
        eq(orders.status, 'READY'),
        eq(orders.fulfillmentType, 'PICKUP'),
      ))
      .returning({ id: orders.id, dailyNumber: orders.dailyNumber, lastCalledAt: orders.lastCalledAt })
    if (!row?.lastCalledAt) {
      // Đơn vừa được hoàn tất/hủy giữa hai câu lệnh.
      const latest = await findOrderState(tx, scope, orderId)
      throw new AppError('STATUS_CONFLICT', 'Đơn vừa đổi trạng thái, vui lòng tải lại', {
        currentStatus: latest?.status ?? null,
        currentPaymentStatus: latest?.paymentStatus ?? null,
      })
    }
    // Không ghi to_state: readyAt của màn gọi số đọc sự kiện có to_state = READY, gọi lại không được làm mới thời gian chờ.
    await insertOrderEvent(tx, scope, { orderId, actorUserId: ctx.userId, eventType: 'CALLED' })
    return { id: row.id, dailyNumber: row.dailyNumber, lastCalledAt: row.lastCalledAt.toISOString() }
  })
}

