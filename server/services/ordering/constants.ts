// Checkout throttling per IP+store is only an anti-bot ceiling: guests on café Wi-Fi share one public IP.
// The real per-customer limits are the open-order caps below (per table / per phone).
import { RATE_POLICIES } from '../../utils/rate-limit-policies'
import type { OrderStatus } from '#shared/enums'

export const CHECKOUT_RATE_LIMIT = RATE_POLICIES.checkout

export const MAX_PUBLIC_CODE_ATTEMPTS = 5

/** Statuses the kitchen still has to work on; unpaid AWAITING_PAYMENT orders never reach the kitchen. */
export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = ['NEW', 'PREPARING', 'READY', 'DELIVERING']
/** Chốt 2026-12-11: tối đa 3 đơn đang làm dở mỗi bàn, 2 mỗi SĐT, 2 đơn chuyển khoản còn treo. */
export const MAX_OPEN_ORDERS_PER_TABLE = 3
export const MAX_OPEN_ORDERS_PER_PHONE = 2
export const MAX_PENDING_TRANSFERS = 2

/**
 * Đơn đặt quá 12 giờ mà chưa đóng (thường là nhân viên quên bấm "Hoàn tất") coi như bị bỏ quên: không còn tính vào giới
 * hạn đơn của bàn/SĐT, không lên màn gọi số, TV bảng món hay danh sách tự in. Cùng cửa sổ với phiếu thu cả bàn.
 */
export const ACTIVE_ORDER_MAX_AGE_MS = 12 * 3_600_000

/** Mốc "còn mới" tính từ `now`: đơn tạo trước mốc này coi như bị bỏ quên (xem `ACTIVE_ORDER_MAX_AGE_MS`). */
export function activeOrderSince(now: Date): Date {
  return new Date(now.getTime() - ACTIVE_ORDER_MAX_AGE_MS)
}
