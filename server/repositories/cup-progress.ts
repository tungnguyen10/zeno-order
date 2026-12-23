import { and, asc, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '../db/client'
import { orderCupProgress, orderItems, orders } from '../db/schema'
import type { OrderScope } from './orders'

const progressInScope = (scope: OrderScope) => and(eq(orderCupProgress.orgId, scope.orgId), eq(orderCupProgress.storeId, scope.storeId))

/** Ly đã tick xong của các đơn (một truy vấn gộp cho cả trang). */
export async function listCupProgress(db: DbOrTx, scope: OrderScope, orderIds: string[]) {
  if (orderIds.length === 0) return []
  return db
    .select({ orderId: orderCupProgress.orderId, cupNo: orderCupProgress.cupNo })
    .from(orderCupProgress)
    .where(and(progressInScope(scope), inArray(orderCupProgress.orderId, orderIds)))
}

/**
 * Khóa dòng đơn (`FOR UPDATE`) trước khi tick: hai người tick cùng lúc, hoặc tick đua với khách hủy, xếp hàng ở đây nên
 * trạng thái đơn và số ly xong luôn khớp nhau.
 */
export async function lockOrderForCups(db: DbOrTx, scope: OrderScope, orderId: string) {
  const [row] = await db
    .select({ id: orders.id, status: orders.status, fulfillmentType: orders.fulfillmentType, paymentStatus: orders.paymentStatus })
    .from(orders)
    .where(and(eq(orders.orgId, scope.orgId), eq(orders.storeId, scope.storeId), eq(orders.id, orderId)))
    .for('update')
    .limit(1)
  return row ?? null
}

export async function listOrderLines(db: DbOrTx, scope: OrderScope, orderId: string) {
  return db
    .select({ id: orderItems.id, qty: orderItems.qty, position: orderItems.position })
    .from(orderItems)
    .where(and(eq(orderItems.orgId, scope.orgId), eq(orderItems.storeId, scope.storeId), eq(orderItems.orderId, orderId)))
    .orderBy(asc(orderItems.position), asc(orderItems.id))
}

export async function listDoneCups(db: DbOrTx, scope: OrderScope, orderId: string): Promise<Set<number>> {
  const rows = await db
    .select({ cupNo: orderCupProgress.cupNo })
    .from(orderCupProgress)
    .where(and(progressInScope(scope), eq(orderCupProgress.orderId, orderId)))
  return new Set(rows.map(row => row.cupNo))
}

export async function insertDoneCup(
  db: DbOrTx,
  scope: OrderScope,
  cup: { orderId: string, cupNo: number, orderItemId: string, doneBy: string },
) {
  await db.insert(orderCupProgress).values({ orgId: scope.orgId, storeId: scope.storeId, ...cup })
}

export async function deleteDoneCup(db: DbOrTx, scope: OrderScope, orderId: string, cupNo: number) {
  await db
    .delete(orderCupProgress)
    .where(and(progressInScope(scope), eq(orderCupProgress.orderId, orderId), eq(orderCupProgress.cupNo, cupNo)))
}
