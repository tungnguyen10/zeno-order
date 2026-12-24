import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from './enums'

export const BOARD_TABS = ['new', 'doing', 'ready', 'other', 'awaiting_payment'] as const
export type BoardTab = (typeof BOARD_TABS)[number]

export const TAB_STATUSES: Record<BoardTab, readonly OrderStatus[]> = {
  new: ['NEW'],
  doing: ['PREPARING'],
  ready: ['READY', 'DELIVERING'],
  other: ['COMPLETED', 'CANCELLED'],
  awaiting_payment: ['AWAITING_PAYMENT'],
}

export const TAB_LABELS: Record<BoardTab, string> = {
  new: 'Mới',
  doing: 'Đang làm',
  ready: 'Sẵn sàng',
  other: 'Khác',
  awaiting_payment: 'Chờ thanh toán',
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: 'Chờ thanh toán',
  NEW: 'Mới',
  PREPARING: 'Đang làm',
  READY: 'Sẵn sàng',
  DELIVERING: 'Đang giao',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  UNPAID: 'Chưa thu',
  PENDING: 'Chờ chuyển khoản',
  PAID: 'Đã thu',
  REVIEW_REQUIRED: 'Cần kiểm tra',
  REFUND_DUE: 'Cần hoàn tiền',
  REFUNDED: 'Đã hoàn tiền',
}

export const FULFILLMENT_LABELS: Record<FulfillmentType, string> = {
  DINE_IN: 'Tại bàn',
  PICKUP: 'Mang đi',
  DELIVERY: 'Giao hàng',
}

/** `ITEM_DONE`/`ITEM_UNDONE`: bếp tick/bỏ tick một ly (`metadata: { cupNo, itemId }`), không đổi trạng thái đơn. */
/** `TABLE_REQUEST`: khách tại bàn gọi nhân viên hoặc xin thanh toán; `TABLE_REQUEST_DONE`: nhân viên đã xử lý (metadata.requestId). */
export type OrderEventType = 'STATUS_CHANGED' | 'CANCELLED' | 'PAYMENT_RECORDED' | 'CALLED' | 'ITEM_DONE' | 'ITEM_UNDONE' | 'TABLE_REQUEST' | 'TABLE_REQUEST_DONE'

/** Trạng thái coi như mọi ly đã xong dù không có dòng `order_cup_progress` (bấm "Đã xong" cả đơn, hoặc đơn cũ). */
export const ALL_CUPS_DONE_STATUSES: readonly OrderStatus[] = ['READY', 'DELIVERING', 'COMPLETED']

/** Trạng thái bếp còn tick/bỏ tick từng ly được. */
export const CUP_TICK_STATUSES: readonly OrderStatus[] = ['NEW', 'PREPARING']

export const GUEST_CANCEL_INTENTS = ['CANCEL', 'EDIT'] as const
export type GuestCancelIntent = (typeof GUEST_CANCEL_INTENTS)[number]

/** Ai đã hủy đơn: giúp nhân viên giải thích khi đối soát hoặc khi thấy số đơn nhảy ("Sửa đơn" tạo đơn mới số kế tiếp). */
export type CancelledBy = 'GUEST_CANCEL' | 'GUEST_EDIT' | 'STAFF' | 'SYSTEM'

export const CANCELLED_BY_LABELS: Record<CancelledBy, string> = {
  GUEST_CANCEL: 'Khách hủy',
  GUEST_EDIT: 'Khách sửa đơn',
  STAFF: 'Quán hủy',
  SYSTEM: 'Tự hủy quá hạn thanh toán',
}

/**
 * Suy ra ai hủy từ sự kiện mới nhất có `to_state = CANCELLED`. Sự kiện khách hủy trước khi có `intent` được coi là
 * khách hủy hẳn; sự kiện không nhận ra được coi là quán hủy (mọi đường hủy khác đều do nhân viên bấm).
 */
export function cancelledByFromEvent(event: { eventType: string, metadata: unknown }): CancelledBy {
  if (event.eventType === 'AUTO_CANCELLED_UNPAID') return 'SYSTEM'
  const meta = event.metadata && typeof event.metadata === 'object' ? event.metadata as Record<string, unknown> : {}
  if (meta.by === 'GUEST') return meta.intent === 'EDIT' ? 'GUEST_EDIT' : 'GUEST_CANCEL'
  return 'STAFF'
}

export function tabForStatus(status: OrderStatus): BoardTab {
  const tab = BOARD_TABS.find(candidate => TAB_STATUSES[candidate].includes(status))
  if (!tab) throw new Error(`No board tab for status ${status}`)
  return tab
}

export interface FlowOrder {
  status: OrderStatus
  fulfillmentType: FulfillmentType
}

/** Các bước tiến mà nhân viên được bấm. Không gồm hủy và bước hệ thống (AWAITING_PAYMENT → NEW). */
export function advanceTargets(order: FlowOrder): OrderStatus[] {
  switch (order.status) {
    case 'NEW':
      return ['PREPARING', 'READY']
    case 'PREPARING':
      return ['READY']
    case 'READY':
      return order.fulfillmentType === 'DELIVERY' ? ['DELIVERING'] : ['COMPLETED']
    case 'DELIVERING':
      return ['COMPLETED']
    default:
      return []
  }
}

export function transitionLabel(order: FlowOrder, to: OrderStatus): string {
  if (to === 'PREPARING') return 'Bắt đầu làm'
  if (to === 'READY') return order.status === 'NEW' ? 'Xong luôn' : 'Đã xong'
  if (to === 'DELIVERING') return 'Đi giao'
  if (to === 'COMPLETED') {
    if (order.fulfillmentType === 'DELIVERY') return 'Đã giao xong'
    return order.fulfillmentType === 'PICKUP' ? 'Khách đã nhận' : 'Đã phục vụ'
  }
  return STATUS_LABELS[to]
}

export function primaryAction(order: FlowOrder): { nextStatus: OrderStatus, label: string } | null {
  const [nextStatus] = advanceTargets(order)
  return nextStatus ? { nextStatus, label: transitionLabel(order, nextStatus) } : null
}

const CANCELLABLE: readonly OrderStatus[] = ['AWAITING_PAYMENT', 'NEW', 'PREPARING']

export function canCancelOrder(order: { status: OrderStatus, paymentStatus: PaymentStatus }, role: 'OWNER' | 'STAFF'): boolean {
  if (!CANCELLABLE.includes(order.status)) return false
  if (role === 'OWNER') return true
  return order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING'
}

export function paymentStatusAfterCancel(current: PaymentStatus): PaymentStatus {
  return current === 'PAID' ? 'REFUND_DUE' : current
}

export function canMarkCashPaid(order: { status: OrderStatus, paymentMethod: PaymentMethod, paymentStatus: PaymentStatus }): boolean {
  return order.paymentMethod === 'PAY_ON_RECEIPT' && order.paymentStatus === 'UNPAID' && order.status !== 'CANCELLED'
}

/**
 * Khách được tự hủy (và "Sửa đơn") khi bếp chưa bắt đầu làm và chưa có tiền nào được ghi nhận.
 * Server kiểm tra lại dưới khoá thanh toán; hàm này chỉ để quyết định có hiện nút hay không.
 */
export function canGuestCancel(order: { status: OrderStatus, paymentStatus: PaymentStatus }): boolean {
  return (order.status === 'NEW' || order.status === 'AWAITING_PAYMENT')
    && (order.paymentStatus === 'UNPAID' || order.paymentStatus === 'PENDING')
}

/** Bước kế tiếp là hoàn tất và đơn trả khi nhận chưa thu: gộp "thu tiền" và "hoàn tất" thành một chạm. */
export function canCompleteWithCash(order: FlowOrder & { paymentMethod: PaymentMethod, paymentStatus: PaymentStatus }): boolean {
  return primaryAction(order)?.nextStatus === 'COMPLETED' && canMarkCashPaid(order)
}
