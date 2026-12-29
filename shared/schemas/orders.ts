import { z } from 'zod'
import { ORDER_STATUSES, PAYMENT_STATUSES } from '../enums'
import { BOARD_TABS, GUEST_CANCEL_INTENTS } from '../order-flow'

export const BOARD_PAGE_SIZE = 30

export const boardQuerySchema = z.object({
  tab: z.enum(BOARD_TABS),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(BOARD_PAGE_SIZE),
  /**
   * Thứ tự lấy trang (tab `other` luôn mới nhất trước). `newest`: cột "Xong" của bếp lấy các đơn mới xong nhất, để đơn vừa
   * xong không rơi ra ngoài trang đầu khi quầy còn nhiều đơn chưa giao.
   */
  sort: z.enum(['oldest', 'newest']).default('oldest'),
})
export type BoardQuery = z.output<typeof boardQuerySchema>

const orderStatus = z.enum(ORDER_STATUSES)

/**
 * Khách tự hủy qua guest token: chỉ khi bếp chưa làm. `intent` cho biết khách hủy hẳn hay hủy để sửa đơn (để nhân viên
 * hiểu vì sao số đơn nhảy); tùy chọn để client cũ vẫn chạy, thiếu thì coi là hủy hẳn.
 */
export const guestCancelSchema = z.object({
  expectedStatus: z.enum(['NEW', 'AWAITING_PAYMENT']),
  intent: z.enum(GUEST_CANCEL_INTENTS).optional(),
})
export type GuestCancelInput = z.output<typeof guestCancelSchema>

export const statusChangeSchema = z.object({
  expectedStatus: orderStatus,
  nextStatus: orderStatus,
  /** Thu tiền mặt và hoàn tất trong cùng một giao dịch (đơn trả khi nhận). */
  collectCash: z.boolean().optional(),
})
  .refine(value => value.expectedStatus !== value.nextStatus, 'Trạng thái mới phải khác trạng thái hiện tại')
  .refine(value => !value.collectCash || value.nextStatus === 'COMPLETED', {
    message: 'Chỉ thu tiền kèm khi hoàn tất đơn',
    path: ['collectCash'],
  })
export type StatusChangeInput = z.output<typeof statusChangeSchema>

/** Tick (`done: true`) hoặc bỏ tick một ly ở bếp (Giai đoạn 2, F3). */
export const cupTickSchema = z.object({ done: z.boolean() })
export type CupTickBody = z.output<typeof cupTickSchema>

export const cancelOrderSchema = z.object({
  expectedStatus: orderStatus,
  reason: z.string().trim().min(2, 'Nhập lý do hủy').max(200, 'Lý do tối đa 200 ký tự'),
})
export type CancelOrderInput = z.output<typeof cancelOrderSchema>

/** Ô tìm lịch sử đơn: phân loại bằng `parseOrderQuery` (shared/order-number.ts). */
export const orderSearchQuerySchema = z.object({ q: z.string().trim().max(64, 'Từ khóa tối đa 64 ký tự').default('') })
export type OrderSearchQuery = z.output<typeof orderSearchQuerySchema>

export const markPaidSchema = z.object({
  expectedPaymentStatus: z.enum(PAYMENT_STATUSES),
  method: z.literal('CASH'),
  note: z.string().trim().max(200, 'Ghi chú tối đa 200 ký tự').optional(),
})
export type MarkPaidInput = z.output<typeof markPaidSchema>

/** Đơn tối đa trong một lần "thu tiền cả bàn" (một bàn hiếm khi quá vài đơn trong một bữa). */
export const TABLE_BILL_MAX_ORDERS = 30

/**
 * Thu tiền mặt cả bàn: đúng các đơn nhân viên đang thấy trên phiếu và đúng tổng tiền đó. Bàn vừa có đơn mới hoặc một đơn
 * vừa được thu riêng thì server từ chối, nhân viên xem lại phiếu rồi thu.
 */
export const collectTableBillSchema = z.object({
  orderIds: z.array(z.uuid()).min(1).max(TABLE_BILL_MAX_ORDERS),
  expectedTotalVnd: z.number().int().nonnegative(),
}).strict()
export type CollectTableBillInput = z.output<typeof collectTableBillSchema>
