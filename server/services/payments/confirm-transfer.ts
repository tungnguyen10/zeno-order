import { z } from 'zod'
import type { FulfillmentType } from '#shared/enums'
import type { StoreContext } from '../../auth/guards'
import type { Db } from '../../db/client'
import { AppError } from '../../utils/errors'
import { storeTransferMode } from './attempts'
import { confirmOrderPayment } from './confirm-payment'
import { lockOrderGraph } from './lock-order-graph'
import { lockOrgPayments } from './payment-lock'
import { canConfirmTransfer } from './transfer-permission'

const uuid = z.uuid()
const conflict = () => new AppError('STATUS_CONFLICT', 'Trạng thái thanh toán của đơn đã thay đổi')

export async function confirmManualTransfer(
  db: Db,
  ctx: StoreContext,
  input: { orderId: string, expectedPaymentStatus: 'PENDING' },
): Promise<{ orderId: string, publicCode: string, fulfillmentType: FulfillmentType, totalVnd: number }> {
  if (!uuid.safeParse(input.orderId).success) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  if (!(await canConfirmTransfer(db, ctx))) throw new AppError('FORBIDDEN', 'Bạn chưa được cấp quyền xác nhận chuyển khoản')
  return db.transaction(async (tx) => {
    await lockOrgPayments(tx, ctx.orgId)
    const { attempts, order } = await lockOrderGraph(tx, { orgId: ctx.orgId, storeId: ctx.storeId, orderId: input.orderId })
    if (!order) throw new AppError('NOT_FOUND', 'Không tìm thấy')
    if (order.paymentMethod !== 'BANK_QR' || order.status !== 'AWAITING_PAYMENT' || order.paymentStatus !== input.expectedPaymentStatus) throw conflict()
    // Only AUTO is refused: with the toggle off (null) already-pending orders stay confirmable.
    if ((await storeTransferMode(tx, ctx)) === 'AUTO') throw conflict()
    await confirmOrderPayment(tx, {
      order,
      method: 'BANK_MANUAL',
      amountVnd: order.totalVnd,
      bankTransactionId: null,
      paymentCodeAttemptId: null,
      actorUserId: ctx.userId,
      late: !attempts.some(a => a.status === 'PENDING'),
      eventType: 'TRANSFER_CONFIRMED',
      note: null,
      metadata: {},
    })
    return { orderId: order.id, publicCode: order.publicCode, fulfillmentType: order.fulfillmentType, totalVnd: order.totalVnd }
  })
}
