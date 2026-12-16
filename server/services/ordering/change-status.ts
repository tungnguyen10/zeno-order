import type { OrderStatus } from '#shared/enums'
import type { OrderActionResult } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { Db } from '../../db/client'
import { findOrderState } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { statusConflict } from './conflicts'
import { assertTransitionAllowed, transitionInTx } from './order-transition'
import { collectCashInTx, notCodError } from './record-cash-payment'

export interface ChangeStatusInput {
  orderId: string
  expectedStatus: OrderStatus
  nextStatus: OrderStatus
  /** Thu tiền mặt kèm khi hoàn tất (đơn trả khi nhận); chỉ hợp lệ với nextStatus = COMPLETED. */
  collectCash?: boolean
}

export async function changeOrderStatus(db: Db, ctx: StoreContext, input: ChangeStatusInput): Promise<OrderActionResult> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  return db.transaction(async (tx) => {
    const current = await findOrderState(tx, scope, input.orderId)
    if (!current) throw new AppError('NOT_FOUND', 'Không tìm thấy')
    if (current.status !== input.expectedStatus) throw statusConflict({ currentStatus: current.status })

    // Kiểm luật trước phần thu tiền để giữ thứ tự lỗi; transitionInTx kiểm lại (hàm thuần, không tốn truy vấn).
    assertTransitionAllowed(current, input.nextStatus, ctx.role)

    if (input.collectCash) {
      // Schema đã ép nextStatus = COMPLETED; kiểm tra lại ở đây vì service cũng được gọi trực tiếp.
      if (input.nextStatus !== 'COMPLETED') {
        throw new AppError('VALIDATION_FAILED', 'Chỉ thu tiền kèm khi hoàn tất đơn', { reason: 'COLLECT_CASH_NOT_COMPLETING' })
      }
      if (current.paymentMethod !== 'PAY_ON_RECEIPT') throw notCodError()
      // Người khác vừa ghi nhận thu tiền: để UI tải lại thay vì hoàn tất mà bỏ qua bước thu.
      if (current.paymentStatus !== 'UNPAID') throw statusConflict({ currentStatus: current.status, currentPaymentStatus: current.paymentStatus })
    }

    const updated = await transitionInTx(tx, scope, {
      orderId: input.orderId,
      from: input.expectedStatus,
      fulfillmentType: current.fulfillmentType,
      to: input.nextStatus,
      actorUserId: ctx.userId,
      actorRole: ctx.role,
    })

    // Cùng transaction: nếu thu tiền thất bại (đua với người khác), cả bước hoàn tất cũng được rollback.
    if (input.collectCash) return collectCashInTx(tx, scope, current, ctx.userId, null)
    return updated
  })
}
