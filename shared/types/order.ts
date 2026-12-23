import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from '../enums'
import type { TableRequestKind } from '../table-requests'

export interface OrderItemOptionSnapshot {
  groupId: string
  groupName: string
  valueId: string
  valueName: string
  priceDeltaVnd: number
}

export type CartStaleReason = 'PRODUCT_UNAVAILABLE' | 'OPTION_INVALID' | 'PRICE_CHANGED'

export interface CartStaleLine {
  /** Index of the offending line in the submitted `items` array. */
  index: number
  productId: string
  name: string | null
  reason: CartStaleReason
  currentUnitPriceVnd: number | null
}

export interface CartStaleDetails {
  lines: CartStaleLine[]
  /** Current fee of the chosen zone; null for non-delivery orders. */
  deliveryFeeVnd: number | null
  /** Current total; null while some line is still stale. */
  totalVnd: number | null
}

export interface PaymentQr {
  bankName: string
  accountNumber: string
  accountHolder: string
  amountVnd: number
  transferContent: string
  imageUrl: string
  expiresAt: string
}

export interface CreateOrderResponse {
  publicCode: string
  /** Số đơn đầy đủ `YYMMDD-NNNN`, duy nhất theo cửa hàng: khóa tra cứu lịch sử. */
  orderNumber: string
  /** Số thứ tự trong ngày; số gọi hiển thị là `shortOrderNumber(dailyNumber)`, ví dụ `0042`. */
  dailyNumber: number
  guestToken: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  totalVnd: number
  qr?: PaymentQr
}

export interface PublicOrderItem {
  name: string
  quantity: number
  unitPriceVnd: number
  lineTotalVnd: number
  options: { name: string, priceDeltaVnd: number }[]
  note: string | null
}

export interface PublicOrderView {
  publicCode: string
  /** Số đơn đầy đủ `YYMMDD-NNNN`, duy nhất theo cửa hàng: khóa tra cứu lịch sử. */
  orderNumber: string
  /** Số thứ tự trong ngày; số gọi hiển thị là `shortOrderNumber(dailyNumber)`, ví dụ `0042`. */
  dailyNumber: number
  status: OrderStatus
  paymentStatus: PaymentStatus
  paymentMethod: PaymentMethod
  fulfillmentType: FulfillmentType
  tableLabel: string | null
  deliveryZoneName: string | null
  deliveryWardName: string | null
  customerName: string | null
  phoneMasked: string | null
  items: PublicOrderItem[]
  subtotalVnd: number
  deliveryFeeVnd: number
  totalVnd: number
  createdAt: string
  store: { name: string, slug: string }
  qr: PaymentQr | null
  /** Bếp chưa làm và chưa ghi nhận tiền: hiện nút "Sửa đơn" / "Hủy đơn". */
  canGuestCancel: boolean
  /**
   * Lúc đơn vào từng trạng thái (lần đầu), cũ trước mới sau, để vẽ timeline cho khách.
   * Chỉ trạng thái và giờ: không có người bấm, lý do hủy hay ghi chú của quán.
   */
  timeline: PublicOrderStep[]
  /** Số ly đã xong / tổng số ly, để hiện "Đã xong 2/3 ly" khi quán đang làm. */
  cupsDone: number
  cupsTotal: number
  /** Đơn tại bàn: khách đã gọi nhân viên / xin thanh toán và chưa ai xử lý. Tùy chọn để phản hồi cũ vẫn đọc được. */
  openRequests?: TableRequestKind[]
}

export interface PublicOrderStep {
  status: OrderStatus
  at: string
}

/** Một dòng đơn cũ dựng lại để nạp vào giỏ (cùng dạng với mục đơn gần đây ở client). */
export interface ReorderItem {
  productId: string
  name: string
  optionValueIds: string[]
  quantity: number
  note: string
}

export interface GuestCancelResponse {
  publicCode: string
  storeSlug: string
  reorder: ReorderItem[]
}
