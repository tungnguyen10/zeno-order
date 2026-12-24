import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from '../enums'
import type { BoardTab, CancelledBy } from '../order-flow'
import type { TableRequestKind } from '../table-requests'

/** Một ly của dòng món (Giai đoạn 2, F2): `cupNo` đánh trên cả đơn, mã ly là `cupCode(dailyNumber, cupNo)`. */
export interface BoardCup {
  cupNo: number
  done: boolean
}

export interface BoardOrderItem {
  id: string
  /** Thứ tự dòng món trong đơn; số ly đánh theo thứ tự này (`expandCups`). */
  position: number
  name: string
  qty: number
  options: string[]
  note: string | null
  unitPriceVnd: number
  lineTotalVnd: number
  /** `qty` ly của dòng này. Đơn đã READY trở đi: mọi ly `done`. */
  cups: BoardCup[]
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
  /** Số ly đã xong / tổng số ly (tổng `qty`), cho dòng "3/5 ly xong". */
  cupsDone: number
  cupsTotal: number
  flags?: OrderFlag[]
  /** Ai đã hủy, chỉ có ở đơn CANCELLED trong tab "Khác", kết quả tìm kiếm và chi tiết đơn. Tùy chọn như `flags`. */
  cancelledBy?: CancelledBy | null
  /** Lúc bếp báo xong, chỉ có ở đơn READY/DELIVERING trên bảng đơn: cột "Xong" của bếp thu gọn đơn xong quá 15 phút. */
  readyAt?: string
}

export interface BoardResponse {
  orders: BoardOrder[]
  nextCursor: string | null
  counts: Record<BoardTab, number>
  /** Đơn mới (NEW) trong 12 giờ qua, mới nhất trước, tối đa 100. */
  newOrderIds: string[]
  /** Đơn đang làm trong 12 giờ qua (mới nhất trước, tối đa 100), không phụ thuộc tab: trình duyệt tự in tem khi thấy đơn vừa vào đây. */
  preparingOrderIds: string[]
  /**
   * Đơn đã xong (READY/DELIVERING) trong 12 giờ qua, mới nhất trước, tối đa 100: đơn đi thẳng từ "Chờ làm" sang "Xong"
   * vẫn được tự in tem. Tùy chọn để phản hồi cũ vẫn đọc được.
   */
  readyOrderIds?: string[]
  /** Đơn khách tự hủy trong 10 phút gần nhất: bếp cần bỏ phiếu đã in. */
  guestCancels: GuestCancelNotice[]
  /** Bàn đang gọi nhân viên / xin thanh toán, chưa ai bấm "Xong" (30 phút gần nhất). Tùy chọn để phản hồi cũ vẫn đọc được. */
  tableRequests?: TableRequestNotice[]
  serverTime: string
}

export interface TableRequestNotice {
  /** Id của sự kiện yêu cầu: nhân viên bấm "Xong" theo id này. */
  id: string
  orderId: string
  publicCode: string
  dailyNumber: number
  tableName: string | null
  kind: TableRequestKind
  at: string
}

export interface GuestTableRequestResponse {
  kind: TableRequestKind
  at: string
  /** Đã có yêu cầu cùng loại đang chờ: không gửi thêm lần nữa. */
  alreadyOpen: boolean
}

/** Một đơn chưa trả tiền trên phiếu "thu tiền cả bàn". */
export interface TableBillOrder {
  id: string
  publicCode: string
  dailyNumber: number
  status: OrderStatus
  totalVnd: number
  createdAt: string
  items: { name: string, qty: number, options: string[] }[]
}

/** Phiếu thu cả bàn: mọi đơn tại bàn trả sau, chưa trả, chưa hủy, đặt trong 12 giờ qua, cũ nhất trước. */
export interface TableBillResponse {
  tableName: string | null
  orders: TableBillOrder[]
  totalVnd: number
}

export interface CollectTableBillResponse {
  paidCount: number
  totalVnd: number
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

/** Kết quả tick/bỏ tick một ly: trạng thái đơn sau khi tick (tick đầu → PREPARING, tick cuối → READY) và tiến độ. */
export interface CupTickResult extends OrderActionResult {
  cupNo: number
  done: boolean
  cupsDone: number
  cupsTotal: number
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

