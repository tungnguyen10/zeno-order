import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from '../enums'
import type { BoardTab, CancelledBy } from '../order-flow'

export interface BoardOrderItem {
  id: string
  name: string
  qty: number
  options: string[]
  note: string | null
  unitPriceVnd: number
  lineTotalVnd: number
}

/** Cảnh báo ngắn cho nhân viên: bàn đặt dồn, SĐT hay hủy, đơn lớn. Để tùy chọn nên fixture cũ không phải sửa. */
export interface OrderFlag {
  kind: 'TABLE_MULTI' | 'PHONE_CANCELS' | 'LARGE_ORDER'
  count?: number
}

export interface BoardOrder {
  id: string
  publicCode: string
  /** Số đơn đầy đủ `YYMMDD-NNNN`, duy nhất theo cửa hàng: khóa tra cứu lịch sử. */
  orderNumber: string
  /** Số thứ tự trong ngày; số gọi hiển thị là `shortOrderNumber(dailyNumber)`, ví dụ `0042`. */
  dailyNumber: number
  status: OrderStatus
  fulfillmentType: FulfillmentType
  paymentMethod: PaymentMethod
  paymentStatus: PaymentStatus
  latePayment: boolean
  tableName: string | null
  customerName: string | null
  customerPhone: string | null
  address: string | null
  deliveryZoneName: string | null
  deliveryWardName: string | null
  notes: string | null
  totalVnd: number
  createdAt: string
  items: BoardOrderItem[]
  flags?: OrderFlag[]
  /** Ai đã hủy, chỉ có ở đơn CANCELLED trong tab "Khác", kết quả tìm kiếm và chi tiết đơn. Tùy chọn như `flags`. */
  cancelledBy?: CancelledBy | null
}

export interface BoardResponse {
  orders: BoardOrder[]
  nextCursor: string | null
  counts: Record<BoardTab, number>
  newOrderIds: string[]
  /** Đơn khách tự hủy trong 10 phút gần nhất: bếp cần bỏ phiếu đã in. */
  guestCancels: GuestCancelNotice[]
  serverTime: string
}

export interface GuestCancelNotice {
  id: string
  publicCode: string
  /** Số gọi in trên phiếu bếp; tùy chọn để phản hồi cũ vẫn đọc được. */
  dailyNumber?: number
  at: string
}

export interface OrderEventView {
  id: string
  eventType: string
  fromState: OrderStatus | null
  toState: OrderStatus | null
  actorName: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}

export interface OrderPaymentView {
  method: 'CASH' | 'SEPAY' | 'BANK_MANUAL'
  amountVnd: number
  note: string | null
  recordedAt: string
}

/**
 * Thẻ khách trong chi tiết đơn (chỉ nhân viên thấy). Số liệu chỉ tính đơn của cửa hàng này: `orderCount` = đơn không bị
 * hủy, `totalSpentVnd` = đơn đã hoàn tất và đã thanh toán. Dữ liệu chỉ dùng nội bộ trong quán.
 */
export interface CustomerSummary {
  id: string
  name: string | null
  phone: string
  orderCount: number
  completedCount: number
  totalSpentVnd: number
  firstOrderAt: string | null
  lastOrderAt: string | null
}

export interface OrderDetailResponse {
  order: BoardOrder
  events: OrderEventView[]
  payment: OrderPaymentView | null
  /** null khi đơn không có SĐT (thường là đơn tại bàn). */
  customer: CustomerSummary | null
}

export interface OrderSearchResponse {
  orders: BoardOrder[]
}

export interface OrderActionResult {
  id: string
  status: OrderStatus
  paymentStatus: PaymentStatus
}

/** Một số trên màn gọi số: KHÔNG có tên, SĐT hay địa chỉ (màn hình quay ra phía khách). */
export interface CallItem {
  id: string
  dailyNumber: number
  /** Lúc bếp bấm "Đã xong" (sự kiện sang READY gần nhất); null khi chưa xong. */
  readyAt: string | null
  /** Lần gần nhất nhân viên bấm "Gọi lại số"; null nếu chưa gọi lại. */
  lastCalledAt: string | null
}

export interface CallBoardResponse {
  preparing: CallItem[]
  /** Mới xong trước. */
  ready: CallItem[]
  serverTime: string
}

