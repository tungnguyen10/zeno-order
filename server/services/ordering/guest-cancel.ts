import { and, asc, eq, sql } from 'drizzle-orm'
import { canGuestCancel } from '#shared/order-flow'
import type { GuestCancelInput } from '#shared/schemas/orders'
import type { GuestCancelResponse, ReorderItem } from '#shared/types/order'
import type { Db } from '../../db/client'
import { orderItems, orders, stores } from '../../db/schema'
import { insertOrderEvent, transitionOrder } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { RATE_POLICIES } from '../../utils/rate-limit-policies'
import { hashToken } from '../../utils/tokens'
import { lockOrderGraph } from '../payments/lock-order-graph'
import { lockOrgPayments } from '../payments/payment-lock'
import { statusConflict } from './conflicts'
import { consumeRateLimit } from './rate-limit'

// Same shape check as the public order view: anything else cannot match a token.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/
const notFound = () => new AppError('NOT_FOUND', 'Không tìm thấy đơn hàng')

/**
 * Khách tự hủy đơn khi bếp chưa bắt đầu làm. "Sửa đơn" = hủy đơn này rồi nạp lại giỏ từ `reorder`
 * để đặt đơn mới với giá hiện tại, nên đối soát vẫn rõ ràng (không sửa đơn đã tạo).
 */
export async function cancelOrderByGuest(db: Db, token: string, input: GuestCancelInput): Promise<GuestCancelResponse> {
  if (!TOKEN_SHAPE.test(token)) throw notFound()
  const [ref] = await db
    .select({ id: orders.id, orgId: orders.orgId, storeId: orders.storeId, storeSlug: stores.slug })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(eq(orders.guestTokenHash, hashToken(token)))
    .limit(1)
  if (!ref) throw notFound()

  // Ngoài transaction để lượt bị từ chối vẫn được đếm.
  if (!(await consumeRateLimit(db, `guest-cancel:${ref.id}`, RATE_POLICIES.guestCancel))) {
    throw new AppError('RATE_LIMITED', 'Bạn thao tác quá nhiều lần, vui lòng báo nhân viên')
  }

  const scope = { orgId: ref.orgId, storeId: ref.storeId }
  return db.transaction(async (tx) => {
    // Cùng thứ tự khoá với webhook/đối soát: không thể hủy xen giữa lúc tiền đang được ghi nhận.
    await lockOrgPayments(tx, ref.orgId)
    const { order } = await lockOrderGraph(tx, { ...scope, orderId: ref.id })
    if (!order) throw notFound()
    if (order.status !== input.expectedStatus || !canGuestCancel(order)) {
      throw new AppError('STATUS_CONFLICT', 'Quán vừa bắt đầu làm món hoặc đơn đã thanh toán, vui lòng báo nhân viên', {
        currentStatus: order.status,
        currentPaymentStatus: order.paymentStatus,
      })
    }

    if (order.paymentMethod === 'BANK_QR') {
      // Giao dịch đã về nhưng chưa khớp xong: để nhân viên xử lý thay vì hủy rồi phải hoàn tiền.
      const pending = await tx.execute(sql`select 1 from bank_transactions b join payment_attempts a on a.payment_code = b.payment_code
        where a.order_id = ${order.id} and b.org_id = ${order.orgId} and b.reconciliation_status in ('RECEIVED', 'REVIEW_REQUIRED') limit 1`)
      if (pending.rows.length > 0) {
        throw new AppError('STATUS_CONFLICT', 'Quán đã nhận giao dịch chuyển khoản, vui lòng báo nhân viên để hủy', {
          currentStatus: order.status,
          currentPaymentStatus: order.paymentStatus,
        })
      }
      // TODO(manual-transfer, migration 0011): từ chối khi orders.transfer_reported_at IS NOT NULL.
    }

    // Tiền về sau khi hủy: matchTransaction đưa đơn sang REFUND_DUE như với đơn tự hủy.
    const updated = await transitionOrder(tx, scope, order.id, {
      from: order.status,
      to: 'CANCELLED',
      onlyIfPaymentStatus: order.paymentStatus,
      setPaymentStatus: 'UNPAID',
    })
    if (!updated) throw statusConflict({ currentStatus: order.status, currentPaymentStatus: order.paymentStatus })

    await insertOrderEvent(tx, scope, {
      orderId: order.id,
      actorUserId: null,
      eventType: 'CANCELLED',
      fromState: order.status,
      toState: 'CANCELLED',
      metadata: { by: 'GUEST', intent: input.intent ?? 'CANCEL', reason: input.intent === 'EDIT' ? 'Khách hủy để sửa đơn' : 'Khách tự hủy', paymentStatus: { from: order.paymentStatus, to: 'UNPAID' } },
    })

    const lines = await tx
      .select({ productId: orderItems.productId, name: orderItems.nameSnapshot, options: orderItems.optionsSnapshotJson, quantity: orderItems.qty, note: orderItems.note })
      .from(orderItems)
      .where(and(eq(orderItems.storeId, order.storeId), eq(orderItems.orderId, order.id)))
      .orderBy(asc(orderItems.position))
    const reorder: ReorderItem[] = lines.flatMap(line => (line.productId
      ? [{ productId: line.productId, name: line.name, optionValueIds: line.options.map(option => option.valueId), quantity: line.quantity, note: line.note ?? '' }]
      : []))
    return { publicCode: order.publicCode, storeSlug: ref.storeSlug, reorder }
  })
}
