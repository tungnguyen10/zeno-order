import type { OrderStatus } from './enums'
import type { OrderFlag } from './types/orders'

/** Đã chốt 2026-12-11: "Đơn lớn" khi từ 1.000.000đ hoặc từ 30 phần. */
export const LARGE_ORDER_VND = 1_000_000
export const LARGE_ORDER_QTY = 30
/** Bàn có từ 2 đơn đang mở thì nhắc bếp gộp lượt giao; SĐT đã tự hủy từ 2 lần trong ngày thì nhắc cẩn thận. */
export const TABLE_MULTI_MIN = 2
export const PHONE_CANCELS_MIN = 2

/** Chỉ đơn bếp còn phải làm mới cần cờ; đơn đã xong hoặc đã hủy thì bỏ. */
export const FLAGGED_STATUSES: readonly OrderStatus[] = ['NEW', 'PREPARING', 'READY', 'DELIVERING']

export interface FlagInput {
  status: OrderStatus
  totalVnd: number
  /** Tổng số phần trong đơn. */
  quantity: number
  /** Số đơn đang mở của cùng bàn (gồm đơn này); null khi không phải đơn tại bàn. */
  tableOpenOrders: number | null
  /** Số lần khách cùng SĐT tự hủy hôm nay; null khi đơn không có SĐT. */
  phoneCancelsToday: number | null
}

export function buildOrderFlags(input: FlagInput): OrderFlag[] {
  if (!FLAGGED_STATUSES.includes(input.status)) return []
  const flags: OrderFlag[] = []
  if (input.tableOpenOrders !== null && input.tableOpenOrders >= TABLE_MULTI_MIN) flags.push({ kind: 'TABLE_MULTI', count: input.tableOpenOrders })
  if (input.phoneCancelsToday !== null && input.phoneCancelsToday >= PHONE_CANCELS_MIN) flags.push({ kind: 'PHONE_CANCELS', count: input.phoneCancelsToday })
  if (input.totalVnd >= LARGE_ORDER_VND || input.quantity >= LARGE_ORDER_QTY) flags.push({ kind: 'LARGE_ORDER' })
  return flags
}

export function flagLabel(flag: OrderFlag): string {
  switch (flag.kind) {
    case 'TABLE_MULTI': return `Bàn có ${flag.count} đơn`
    case 'PHONE_CANCELS': return `SĐT đã hủy ${flag.count} lần`
    case 'LARGE_ORDER': return 'Đơn lớn'
  }
}
