import { z } from 'zod'

/** Khách ngồi tại bàn bấm từ trang theo dõi đơn: gọi nhân viên, hoặc xin thanh toán. */
export const TABLE_REQUEST_KINDS = ['CALL_STAFF', 'BILL'] as const
export type TableRequestKind = (typeof TABLE_REQUEST_KINDS)[number]

export const tableRequestSchema = z.object({ kind: z.enum(TABLE_REQUEST_KINDS) }).strict()
export type TableRequestInput = z.infer<typeof tableRequestSchema>

/** Yêu cầu chưa ai xử lý quá 30 phút thì coi như đã cũ: không hiện cho nhân viên nữa, khách bấm lại được. */
export const TABLE_REQUEST_WINDOW_MS = 30 * 60_000
/** Chỉ đơn tại bàn trong vòng 12 giờ mới gửi được yêu cầu (link theo dõi cũ không gọi nhân viên được nữa). */
export const TABLE_REQUEST_ORDER_MAX_AGE_MS = 12 * 3_600_000

export const TABLE_REQUEST_LABELS: Record<TableRequestKind, string> = {
  CALL_STAFF: 'gọi nhân viên',
  BILL: 'xin thanh toán',
}

export const isTableRequestKind = (value: unknown): value is TableRequestKind =>
  (TABLE_REQUEST_KINDS as readonly unknown[]).includes(value)
