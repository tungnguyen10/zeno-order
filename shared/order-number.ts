import { normalizeVnPhone } from './phone'
import { normalizeSearch } from './text-search'

/**
 * Số đơn của Giai đoạn 2.
 * - Số đầy đủ `YYMMDD-NNNN` (ví dụ `261214-0042`): duy nhất theo cửa hàng, dùng để tra cứu lịch sử, đối soát, báo cáo.
 * - Số gọi `NNNN` (ví dụ `0042`): đọc/gọi tại quầy; lặp lại mỗi ngày nên KHÔNG dùng làm khóa tra cứu.
 * Ngày là ngày theo giờ Việt Nam (UTC+7). Không có trần: vượt 9999 thì số tự dài ra (`10000`), không bị cắt.
 */
export const DAILY_NUMBER_MIN_DIGITS = 4

export function shortOrderNumber(dailyNumber: number): string {
  return String(dailyNumber).padStart(DAILY_NUMBER_MIN_DIGITS, '0')
}

/** `orderDate` dạng `YYYY-MM-DD`. */
export function formatOrderNumber(orderDate: string, dailyNumber: number): string {
  const yymmdd = `${orderDate.slice(2, 4)}${orderDate.slice(5, 7)}${orderDate.slice(8, 10)}`
  return `${yymmdd}-${shortOrderNumber(dailyNumber)}`
}

/** Tên khách đã chuẩn hóa để tìm kiếm (chữ thường, bỏ dấu, gộp khoảng trắng); `null` khi không có tên. */
export function customerNameSearch(name: string | null | undefined): string | null {
  return normalizeSearch(name ?? '') || null
}

/** Escape ký tự đại diện của LIKE để từ khóa luôn được hiểu theo nghĩa đen; dùng kèm `ESCAPE '\'`. */
export function escapeLike(token: string): string {
  return token.replace(/[\\%_]/g, char => `\\${char}`)
}

export type OrderQuery =
  | { kind: 'empty' }
  /** `261214-0042`, `261214 0042` hoặc `2612140042`. */
  | { kind: 'order_number', orderNumber: string }
  /** Đúng 4 chữ số: có thể là số gọi (`0042`) hoặc 4 số cuối SĐT, nên tìm theo cả hai. */
  | { kind: 'digits4', digits: string }
  /** SĐT đầy đủ, đã chuẩn hóa `0xxxxxxxxx`. */
  | { kind: 'phone', phone: string }
  /** 5–9 chữ số: phần cuối SĐT. */
  | { kind: 'phone_suffix', digits: string }
  /** Tên khách: các từ đã chuẩn hóa; mọi từ phải xuất hiện. */
  | { kind: 'name', tokens: string[] }

// Phần số trong ngày tối đa 5 chữ số: đủ cho mọi quán thực tế, và chuỗi số dài hơn không bị hiểu nhầm là số đơn.
const ORDER_NUMBER = /^(\d{6})[-\s]?(\d{4,5})$/
const DIGIT_SEPARATORS = /[\s.-]/g
const MIN_NAME_LENGTH = 2

/** Phân loại ô tìm kiếm lịch sử đơn. Thuần, không truy cập DB. */
export function parseOrderQuery(raw: string): OrderQuery {
  const q = raw.trim()
  if (q === '') return { kind: 'empty' }

  // SĐT trước: SĐT 10 chữ số cũng khớp mẫu 6 + 4 chữ số, nhưng số đơn không bao giờ bắt đầu bằng 0 hay 84
  // (YY của năm 20xx), nên thứ tự này không làm mất số đơn nào.
  const phone = normalizeVnPhone(q)
  if (phone) return { kind: 'phone', phone }

  const number = ORDER_NUMBER.exec(q)
  if (number) return { kind: 'order_number', orderNumber: `${number[1]}-${number[2]}` }

  const digits = q.replace(DIGIT_SEPARATORS, '')
  if (/^\d+$/.test(digits)) {
    if (digits.length === 4) return { kind: 'digits4', digits }
    if (digits.length >= 5 && digits.length <= 9) return { kind: 'phone_suffix', digits }
    return { kind: 'empty' }
  }

  const tokens = normalizeSearch(q).split(' ').filter(Boolean)
  if (tokens.join(' ').length < MIN_NAME_LENGTH) return { kind: 'empty' }
  return { kind: 'name', tokens }
}
