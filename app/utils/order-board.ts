import type { OrderStatus } from '#shared/enums'
import { tabForStatus, type BoardTab } from '#shared/order-flow'
import type { BoardOrder } from '#shared/types/orders'

export type TabCounts = Record<BoardTab, number>

export function emptyCounts(): TabCounts {
  return { new: 0, doing: 0, ready: 0, other: 0, awaiting_payment: 0 }
}

/** `seen === null` nghĩa là lần tải đầu: không báo gì. */
export function detectNewOrderIds(seen: ReadonlySet<string> | null, current: readonly string[]): string[] {
  if (seen === null) return []
  return current.filter(id => !seen.has(id))
}

export function applyStatus(orders: readonly BoardOrder[], id: string, next: OrderStatus, tab: BoardTab): BoardOrder[] {
  if (tabForStatus(next) !== tab) return orders.filter(order => order.id !== id)
  return orders.map(order => (order.id === id ? { ...order, status: next } : order))
}

export function shiftCounts(counts: TabCounts, from: OrderStatus, to: OrderStatus): TabCounts {
  const fromTab = tabForStatus(from)
  const toTab = tabForStatus(to)
  if (fromTab === toTab) return counts
  const next = { ...counts }
  if (fromTab !== 'other') next[fromTab] = Math.max(0, next[fromTab] - 1)
  if (toTab !== 'other') next[toTab] += 1
  return next
}

export function mergePage(existing: readonly BoardOrder[], incoming: readonly BoardOrder[]): BoardOrder[] {
  const seen = new Set(existing.map(order => order.id))
  return [...existing, ...incoming.filter(order => !seen.has(order.id))]
}

export const TRANSFER_OVERDUE_MINUTES = 15

export function transferOverdueMinutes(createdAt: string, now: number): number | null {
  const minutes = Math.floor((now - Date.parse(createdAt)) / 60_000)
  return minutes > TRANSFER_OVERDUE_MINUTES ? minutes : null
}

/** Reported first, then overdue, otherwise server order. Only reorders the loaded items. */
export function sortAwaiting(orders: BoardOrder[], now: number): BoardOrder[] {
  const rank = (o: BoardOrder) => o.transfer?.reportedAt ? 0 : o.transfer && transferOverdueMinutes(o.createdAt, now) !== null ? 1 : 2
  return orders.map((order, index) => ({ order, index })).sort((a, b) => rank(a.order) - rank(b.order) || a.index - b.index).map(x => x.order)
}
