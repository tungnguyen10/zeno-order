import type { BoardOrder, BoardOrderItem } from '#shared/types/orders'

type LooseItem = Omit<BoardOrderItem, 'position' | 'cups'> & Partial<Pick<BoardOrderItem, 'position' | 'cups'>>
export type LooseBoardOrder = Omit<BoardOrder, 'items' | 'cupsDone' | 'cupsTotal'> & {
  items: LooseItem[]
  cupsDone?: number
  cupsTotal?: number
}

/**
 * Điền phần ly (Giai đoạn 2, F2) cho fixture đơn viết tay: `position` theo thứ tự dòng, mỗi dòng `qty` ly đánh số trên
 * cả đơn, chưa ly nào xong (đơn READY trở đi: mọi ly xong, như server). Giá trị đã truyền thì giữ nguyên.
 */
export function withCups(order: LooseBoardOrder): BoardOrder {
  const allDone = ['READY', 'DELIVERING', 'COMPLETED'].includes(order.status)
  let next = 1
  const items = order.items.map((item, index) => {
    const cups = item.cups ?? Array.from({ length: item.qty }, () => ({ cupNo: next++, done: allDone }))
    if (item.cups) next += item.qty
    return { ...item, position: item.position ?? index, cups }
  })
  const all = items.flatMap(item => item.cups)
  return {
    ...order,
    items,
    cupsDone: order.cupsDone ?? all.filter(cup => cup.done).length,
    cupsTotal: order.cupsTotal ?? all.length,
  }
}
