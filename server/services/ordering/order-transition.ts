import type { FulfillmentType, OrderStatus } from '#shared/enums'
import type { StoreRole } from '#shared/types/identity'
import type { Tx } from '../../db/client'
import { findOrderState, insertOrderEvent, transitionOrder, type OrderScope } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { statusConflict } from './conflicts'
import { nextStatuses } from './transitions'

/**
 * Luật chuyển trạng thái theo vai trò (`nextStatuses`). Hủy đi qua endpoint riêng vì bắt buộc có lý do và có quy tắc
 * thu tiền, nên `CANCELLED` luôn bị từ chối ở đây.
 */
export function assertTransitionAllowed(
  order: { status: OrderStatus, fulfillmentType: FulfillmentType },
  to: OrderStatus,
  actorRole: StoreRole,
): void {
  if (to === 'CANCELLED' || !nextStatuses(order, actorRole).includes(to)) {
    throw new AppError('VALIDATION_FAILED', 'Không thể chuyển sang trạng thái này', {
      reason: 'TRANSITION_NOT_ALLOWED',
      from: order.status,
      to,
    })
  }
}

export interface TransitionInTxInput {
  orderId: string
  /** Trạng thái đã đọc trong transaction này; chỉ đổi được khi đơn vẫn ở trạng thái đó. */
  from: OrderStatus
  fulfillmentType: FulfillmentType
  to: OrderStatus
  actorUserId: string
  actorRole: StoreRole
}

/**
 * Lõi chuyển trạng thái do nhân viên thực hiện, chạy trong transaction của người gọi: kiểm luật theo vai trò, đổi trạng
 * thái có điều kiện `WHERE status = from`, ghi sự kiện `STATUS_CHANGED`. Dùng chung cho nút chuyển trạng thái
 * (`changeOrderStatus`) và tick từng ly (`cup-progress.ts`, Giai đoạn 2 F3), nên sự kiện ghi ra giống hệt nhau.
 *
 * Điều kiện `WHERE status = from` là điểm duy nhất ngăn hai người cùng đổi một đơn: người kia đã commit thì không còn
 * khớp và trả `STATUS_CONFLICT` kèm trạng thái mới nhất.
 */
export async function transitionInTx(tx: Tx, scope: OrderScope, input: TransitionInTxInput) {
  assertTransitionAllowed({ status: input.from, fulfillmentType: input.fulfillmentType }, input.to, input.actorRole)

  const updated = await transitionOrder(tx, scope, input.orderId, { from: input.from, to: input.to })
  if (!updated) {
    const latest = await findOrderState(tx, scope, input.orderId)
    throw statusConflict({ currentStatus: latest?.status ?? null })
  }

  await insertOrderEvent(tx, scope, {
    orderId: input.orderId,
    actorUserId: input.actorUserId,
    eventType: 'STATUS_CHANGED',
    fromState: input.from,
    toState: input.to,
  })
  return updated
}
