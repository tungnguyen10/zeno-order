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
