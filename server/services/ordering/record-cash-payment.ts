import type { PaymentStatus } from '#shared/enums'
import type { OrderActionResult } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { Db, Tx } from '../../db/client'
import { isUniqueViolation } from '../../db/errors'
import { findOrderState, insertCashPayment, insertOrderEvent, markOrderPaid, type OrderScope } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { statusConflict } from './conflicts'

export interface RecordCashPaymentInput {
  orderId: string
  expectedPaymentStatus: PaymentStatus
  note?: string
}

type OrderState = NonNullable<Awaited<ReturnType<typeof findOrderState>>>

export const notCodError = () => new AppError('VALIDATION_FAILED', 'Chỉ ghi nhận thu tiền mặt cho đơn trả khi nhận', { reason: 'NOT_COD' })

/**
 * Ghi nhận tiền mặt bên trong transaction của caller: UNPAID → PAID, một dòng order_payments, một event.
 * Caller đã kiểm tra đơn là PAY_ON_RECEIPT và đang UNPAID; các điều kiện WHERE ở đây chặn mọi cuộc đua còn lại.
 */
export async function collectCashInTx(
  tx: Tx,
  scope: OrderScope,
  order: Pick<OrderState, 'id' | 'totalVnd'>,
  actorUserId: string,
  note: string | null,
): Promise<OrderActionResult> {
  const updated = await markOrderPaid(tx, scope, order.id, 'UNPAID')
  if (!updated) {
    const latest = await findOrderState(tx, scope, order.id)
    throw statusConflict({ currentStatus: latest?.status ?? null, currentPaymentStatus: latest?.paymentStatus ?? null })
  }

  try {
    await insertCashPayment(tx, scope, { orderId: order.id, amountVnd: order.totalVnd, recordedBy: actorUserId, note })
  }
  catch (err) {
    if (isUniqueViolation(err, 'order_payments_order_uq')) throw statusConflict({ currentStatus: updated.status, currentPaymentStatus: updated.paymentStatus })
    throw err
  }

  await insertOrderEvent(tx, scope, {
    orderId: order.id,
    actorUserId,
    eventType: 'PAYMENT_RECORDED',
    metadata: { method: 'CASH', amountVnd: order.totalVnd, paymentStatus: { from: 'UNPAID', to: 'PAID' }, ...(note ? { note } : {}) },
  })
  return updated
}

export async function recordCashPayment(db: Db, ctx: StoreContext, input: RecordCashPaymentInput): Promise<OrderActionResult> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const note = input.note?.trim() ? input.note.trim() : null
  return db.transaction(async (tx) => {
    const current = await findOrderState(tx, scope, input.orderId)
    if (!current) throw new AppError('NOT_FOUND', 'Không tìm thấy')
    const conflict = () => statusConflict({ currentStatus: current.status, currentPaymentStatus: current.paymentStatus })
    if (current.paymentStatus !== input.expectedPaymentStatus || current.status === 'CANCELLED') throw conflict()
    if (current.paymentMethod !== 'PAY_ON_RECEIPT') throw notCodError()
    if (current.paymentStatus !== 'UNPAID') throw conflict()

    return collectCashInTx(tx, scope, current, ctx.userId, note)
  })
}
