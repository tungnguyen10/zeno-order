import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { orders } from '../../db/schema'
import { AppError } from '../../utils/errors'
import { type OrderRef, storeTransferMode } from './attempts'

/** Records the customer's "I have transferred" claim once; later calls return the first timestamp. */
export async function reportTransfer(db: Db, ref: OrderRef, now = new Date()): Promise<{ reported: boolean, reportedAt: Date, publicCode: string, totalVnd: number }> {
  const [order] = await db.select().from(orders).where(and(eq(orders.orgId, ref.orgId), eq(orders.storeId, ref.storeId), eq(orders.id, ref.orderId)))
  if (!order) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  const pending = order.paymentMethod === 'BANK_QR' && order.status === 'AWAITING_PAYMENT' && order.paymentStatus === 'PENDING'
  if (!pending || (await storeTransferMode(db, ref)) === 'AUTO') throw new AppError('STATUS_CONFLICT', 'Đơn này không cần báo chuyển khoản')
  const updated = await db.update(orders).set({ transferReportedAt: now })
    .where(and(
      eq(orders.id, order.id),
      eq(orders.status, 'AWAITING_PAYMENT'),
      eq(orders.paymentStatus, 'PENDING'),
      isNull(orders.transferReportedAt),
    ))
    .returning({ id: orders.id })
  return {
    reported: updated.length === 1,
    reportedAt: updated.length === 1 ? now : (order.transferReportedAt ?? now),
    publicCode: order.publicCode,
    totalVnd: order.totalVnd,
  }
}
