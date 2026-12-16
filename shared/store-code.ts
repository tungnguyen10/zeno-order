import { z } from 'zod'

/**
 * Mã cửa hàng (Giai đoạn 2, phần E): mã ngắn do chủ quán tự nhập, ghép vào đầu số đơn (`Q7-261216-0042`).
 * 2–6 ký tự in hoa hoặc số, bắt đầu bằng chữ cái để không lẫn với ngày/SĐT khi tìm kiếm. Duy nhất trong một tổ chức.
 * Phải khớp `stores_code_format_check` trong DB.
 */
export const STORE_CODE_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/

export const STORE_CODE_FORMAT_MESSAGE = 'Mã cửa hàng gồm 2–6 chữ cái hoặc số, bắt đầu bằng chữ cái'

/** Bỏ khoảng trắng, bỏ dấu tiếng Việt và viết hoa: " q7 " → "Q7", "Hà Đông" → "HADONG". Không tự sửa ký tự khác. */
export function normalizeStoreCode(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'D')
    .replace(/\s+/g, '')
    .toUpperCase()
}

export function isStoreCode(value: string): boolean {
  return STORE_CODE_PATTERN.test(value)
}

/** Ô "Mã cửa hàng": chuẩn hóa trước khi kiểm tra định dạng. Dùng chung cho onboarding và cài đặt. */
export const storeCodeSchema = z.string()
  .transform(normalizeStoreCode)
  .pipe(z.string().regex(STORE_CODE_PATTERN, STORE_CODE_FORMAT_MESSAGE))
