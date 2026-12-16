import { formatOrderNumber } from '#shared/order-number'
import { isStoreCode, normalizeStoreCode } from '#shared/store-code'
import { toVnDate } from '#shared/vn-date'

/** Mã dùng cho ví dụ khi ô "Mã cửa hàng" còn trống hoặc chưa hợp lệ. */
export const STORE_CODE_EXAMPLE = 'Q7'

/**
 * Số đơn mẫu cho gợi ý dưới ô "Mã cửa hàng": ghép mã đang gõ (đã chuẩn hóa) với ngày hôm nay, số 42.
 * Mã chưa hợp lệ thì dùng `Q7` để gợi ý vẫn đúng định dạng.
 */
export function orderNumberExample(rawCode: string | null | undefined, now: Date = new Date()): string {
  const code = normalizeStoreCode(rawCode ?? '')
  return formatOrderNumber(isStoreCode(code) ? code : STORE_CODE_EXAMPLE, toVnDate(now), 42)
}
