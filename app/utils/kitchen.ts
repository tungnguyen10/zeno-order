import type { OrderStatus } from '#shared/enums'
import { advanceTargets, transitionLabel } from '#shared/order-flow'
import { cupCode } from '#shared/order-number'
import type { BoardOrder } from '#shared/types/orders'

/** Màn bếp đổi màu theo thời gian khách đã chờ: vàng từ 5 phút, đỏ từ 10 phút (đã chốt 2026-12-11). */
export const WAIT_WARN_MIN = 5
export const WAIT_LATE_MIN = 10

export type WaitLevel = 'ok' | 'warn' | 'late'

export function waitMinutes(createdAt: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60_000))
}

export function waitLevel(createdAt: string, now: number): WaitLevel {
  const minutes = waitMinutes(createdAt, now)
  if (minutes >= WAIT_LATE_MIN) return 'late'
  if (minutes >= WAIT_WARN_MIN) return 'warn'
  return 'ok'
}

/** Chữ đi kèm màu, để không chỉ dựa vào màu: "Vừa nhận" hoặc "Chờ 7 phút". */
export function waitLabel(createdAt: string, now: number): string {
  const minutes = waitMinutes(createdAt, now)
  return minutes < 1 ? 'Vừa nhận' : `Chờ ${minutes} phút`
}

/** Gộp đơn mới và đơn đang làm: bỏ trùng theo id, đơn chờ lâu nhất lên đầu. */
export function mergeKitchenQueue(newOrders: readonly BoardOrder[], doingOrders: readonly BoardOrder[]): BoardOrder[] {
  const byId = new Map<string, BoardOrder>()
  for (const order of [...newOrders, ...doingOrders]) byId.set(order.id, order)
  return [...byId.values()].sort((a, b) => {
    const byTime = Date.parse(a.createdAt) - Date.parse(b.createdAt)
    if (byTime !== 0) return byTime
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

export interface KitchenItemTotal {
  key: string
  name: string
  options: string[]
  qty: number
}

/**
 * Tổng số phần còn phải làm: cùng món và cùng bộ option thì cộng dồn, ghi chú riêng từng dòng không tách nhóm.
 * Ly đã tick xong không tính nữa; dòng đã xong hết thì bỏ hẳn.
 */
export function aggregateItems(orders: readonly BoardOrder[]): KitchenItemTotal[] {
  const totals = new Map<string, KitchenItemTotal>()
  for (const order of orders) {
    for (const item of order.items) {
      const qty = item.qty - item.cups.filter(cup => cup.done).length
      if (qty <= 0) continue
      const options = [...item.options].sort((a, b) => a.localeCompare(b, 'vi'))
      const key = JSON.stringify([item.name, options])
      const existing = totals.get(key)
      if (existing) existing.qty += qty
      else totals.set(key, { key, name: item.name, options, qty })
    }
  }
  return [...totals.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'vi') || a.key.localeCompare(b.key))
}

export interface KitchenAction {
  nextStatus: OrderStatus
  label: string
  primary: boolean
}

/** Nhãn nút báo xong cả đơn khi còn ly chưa tick: nói rõ là bỏ qua việc tick từng ly. */
export const FINISH_WHOLE_ORDER_LABEL = 'Xong cả đơn'

/**
 * Bếp chỉ có hai việc: nhận làm và báo xong. Bước giao khách thuộc trang Đơn hàng.
 * Còn ly chưa tick thì nút báo xong ghi "Xong cả đơn" (mọi ly của đơn coi như xong).
 */
export function kitchenActions(order: Pick<BoardOrder, 'status' | 'fulfillmentType' | 'cupsDone' | 'cupsTotal'>): KitchenAction[] {
  if (order.status !== 'NEW' && order.status !== 'PREPARING') return []
  const cupsLeft = order.cupsDone < order.cupsTotal
  return advanceTargets(order)
    .filter(next => next === 'PREPARING' || next === 'READY')
    .map((nextStatus, index) => ({
      nextStatus,
      label: nextStatus === 'READY' && cupsLeft ? FINISH_WHOLE_ORDER_LABEL : transitionLabel(order, nextStatus),
      primary: index === 0,
    }))
}

/** Tên đọc của ô tick: "Ly 0042-3, Trà vải, chưa xong". */
export function cupAriaLabel(dailyNumber: number, cupNo: number, itemName: string, done: boolean): string {
  return `Ly ${cupCode(dailyNumber, cupNo)}, ${itemName}, ${done ? 'đã xong' : 'chưa xong'}`
}

/** "3/5 ly xong". */
export function cupProgressLabel(order: Pick<BoardOrder, 'cupsDone' | 'cupsTotal'>): string {
  return `${order.cupsDone}/${order.cupsTotal} ly xong`
}

/** Một dòng tóm tắt món cho phiếu đã xong: "2× Trà đào · 1× Bạc xỉu". */
export function itemsLine(order: Pick<BoardOrder, 'items'>): string {
  return order.items.map(item => `${item.qty}× ${item.name}`).join(' · ')
}

/** Ba cột của màn bếp, theo bước làm. */
export const KITCHEN_LANES = ['waiting', 'doing', 'done'] as const
export type KitchenLane = (typeof KITCHEN_LANES)[number]
export const KITCHEN_LANE_LABELS: Record<KitchenLane, string> = { waiting: 'Chờ làm', doing: 'Đang làm', done: 'Xong' }

/** Nút đầu trang bếp: dưới 500px bề ngang khung chứa chỉ còn biểu tượng 44px, để cả hàng nút nằm gọn một dòng. */
export const ICON_ONLY_NARROW = '@max-[499px]:min-w-11 @max-[499px]:px-0'
/** Tên nút ẩn khi hẹp (vẫn là tên đọc của nút cho trình đọc màn hình). */
export const LABEL_WIDE_ONLY = 'sr-only @min-[500px]:not-sr-only'
