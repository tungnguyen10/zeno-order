import { CUP_TICK_STATUSES } from '#shared/order-flow'
import { expandCups } from '#shared/order-number'
import type { CupTickResult } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { Db } from '../../db/client'
import { deleteDoneCup, insertDoneCup, listDoneCups, listOrderLines, lockOrderForCups } from '../../repositories/cup-progress'
import { insertOrderEvent } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { statusConflict } from './conflicts'
import { transitionInTx } from './order-transition'

export interface CupTickInput {
  orderId: string
  cupNo: number
  done: boolean
}

/**
 * Bếp tick/bỏ tick một ly (Giai đoạn 2, F3). Một transaction, khóa dòng đơn trước.
 *
 * - Chỉ khi đơn đang NEW/PREPARING; trạng thái khác → STATUS_CONFLICT để UI tải lại. `cupNo` ngoài `1..N` → NOT_FOUND.
 * - Tick ly đầu của đơn NEW → PREPARING; tick ly cuối → READY. Đơn 1 ly đang NEW ghi cả hai bước, để "tick đầu → đang
 *   làm" luôn đúng và có mốc bắt đầu làm. Chuyển trạng thái đi qua `transitionInTx` nên sự kiện giống hệt nút bấm.
 * - Bỏ tick về 0/N vẫn giữ PREPARING: lùi về NEW sẽ mở lại nút hủy/sửa của khách cho đơn bếp đã bắt đầu làm.
 * - Mỗi lần tick/bỏ tick ghi ITEM_DONE/ITEM_UNDONE (`metadata: { cupNo, itemId }`). Tick lại ly đã xong, hoặc bỏ tick
 *   ly chưa xong, không ghi gì và trả trạng thái hiện tại.
 * - Không gửi push khi sang READY: màn gọi số và banner khách đọc sự kiện READY qua polling.
 */
export async function setCupDone(db: Db, ctx: StoreContext, input: CupTickInput): Promise<CupTickResult> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  return db.transaction(async (tx) => {
    const order = await lockOrderForCups(tx, scope, input.orderId)
    if (!order) throw new AppError('NOT_FOUND', 'Không tìm thấy')

    const cups = expandCups(await listOrderLines(tx, scope, input.orderId))
    const cup = cups[input.cupNo - 1]
    if (!cup) throw new AppError('NOT_FOUND', 'Không tìm thấy ly này')
    if (!CUP_TICK_STATUSES.includes(order.status)) throw statusConflict({ currentStatus: order.status })

    const done = await listDoneCups(tx, scope, input.orderId)
    let status = order.status
    const result = () => ({
      id: order.id,
      status,
      paymentStatus: order.paymentStatus,
      cupNo: input.cupNo,
      done: done.has(input.cupNo),
      cupsDone: done.size,
      cupsTotal: cups.length,
    })
    if (done.has(input.cupNo) === input.done) return result()

    const metadata = { cupNo: input.cupNo, itemId: cup.itemId }
    if (!input.done) {
      await deleteDoneCup(tx, scope, input.orderId, input.cupNo)
      done.delete(input.cupNo)
      await insertOrderEvent(tx, scope, { orderId: input.orderId, actorUserId: ctx.userId, eventType: 'ITEM_UNDONE', metadata })
      return result()
    }

    await insertDoneCup(tx, scope, { orderId: input.orderId, cupNo: input.cupNo, orderItemId: cup.itemId, doneBy: ctx.userId })
    done.add(input.cupNo)
    await insertOrderEvent(tx, scope, { orderId: input.orderId, actorUserId: ctx.userId, eventType: 'ITEM_DONE', metadata })

    const move = { orderId: input.orderId, fulfillmentType: order.fulfillmentType, actorUserId: ctx.userId, actorRole: ctx.role }
    if (status === 'NEW') {
      await transitionInTx(tx, scope, { ...move, from: 'NEW', to: 'PREPARING' })
      status = 'PREPARING'
    }
    if (done.size === cups.length) {
      await transitionInTx(tx, scope, { ...move, from: 'PREPARING', to: 'READY' })
      status = 'READY'
    }
    return result()
  })
}
