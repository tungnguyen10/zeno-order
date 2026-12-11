import type { OrderStatus } from '#shared/enums'
import { advanceTargets, transitionLabel } from '#shared/order-flow'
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

/** Tổng số phần cần làm: cùng món và cùng bộ option thì cộng dồn, ghi chú riêng từng dòng không tách nhóm. */
export function aggregateItems(orders: readonly BoardOrder[]): KitchenItemTotal[] {
  const totals = new Map<string, KitchenItemTotal>()
  for (const order of orders) {
    for (const item of order.items) {
      const options = [...item.options].sort((a, b) => a.localeCompare(b, 'vi'))
      const key = JSON.stringify([item.name, options])
      const existing = totals.get(key)
      if (existing) existing.qty += item.qty
      else totals.set(key, { key, name: item.name, options, qty: item.qty })
    }
  }
  return [...totals.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'vi') || a.key.localeCompare(b.key))
}

export interface KitchenAction {
  nextStatus: OrderStatus
  label: string
  primary: boolean
}

/** Bếp chỉ có hai việc: nhận làm và báo xong. Bước giao khách thuộc trang Đơn hàng. */
export function kitchenActions(order: Pick<BoardOrder, 'status' | 'fulfillmentType'>): KitchenAction[] {
  if (order.status !== 'NEW' && order.status !== 'PREPARING') return []
  return advanceTargets(order)
    .filter(next => next === 'PREPARING' || next === 'READY')
    .map((nextStatus, index) => ({ nextStatus, label: transitionLabel(order, nextStatus), primary: index === 0 }))
}
