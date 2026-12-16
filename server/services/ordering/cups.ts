import type { OrderStatus } from '#shared/enums'
import { ALL_CUPS_DONE_STATUSES } from '#shared/order-flow'
import { expandCups } from '#shared/order-number'
import type { BoardCup } from '#shared/types/orders'

/**
 * Gắn từng ly vào dòng món (Giai đoạn 2, F2). Đơn đã READY trở đi coi như mọi ly xong (bấm "Đã xong" cả đơn không ghi
 * dòng cho từng ly, đơn cũ không có dòng nào); trạng thái khác thì ly xong là ly có trong `doneCupNos`.
 * Giữ nguyên thứ tự dòng món đầu vào; số ly do `expandCups` đánh theo `position`.
 */
export function attachCups<T extends { id: string, qty: number, position: number }>(
  status: OrderStatus,
  items: readonly T[],
  doneCupNos: ReadonlySet<number>,
): { items: (T & { cups: BoardCup[] })[], cupsDone: number, cupsTotal: number } {
  const allDone = ALL_CUPS_DONE_STATUSES.includes(status)
  const byItem = new Map<string, BoardCup[]>()
  let cupsDone = 0
  const slots = expandCups(items)
  for (const slot of slots) {
    const done = allDone || doneCupNos.has(slot.cupNo)
    if (done) cupsDone++
    const list = byItem.get(slot.itemId) ?? []
    list.push({ cupNo: slot.cupNo, done })
    byItem.set(slot.itemId, list)
  }
  return {
    items: items.map(item => ({ ...item, cups: byItem.get(item.id) ?? [] })),
    cupsDone,
    cupsTotal: slots.length,
  }
}
