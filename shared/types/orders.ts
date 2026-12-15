import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from '../enums'
import type { BoardTab } from '../order-flow'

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

export interface OrderDetailResponse {
  order: BoardOrder
  events: OrderEventView[]
  payment: OrderPaymentView | null
}

export interface OrderActionResult {
  id: string
  status: OrderStatus
  paymentStatus: PaymentStatus
}
