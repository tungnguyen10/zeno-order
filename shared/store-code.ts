import { z } from 'zod'

/**
 * Mã cửa hàng (Giai đoạn 2, phần E): mã ngắn do chủ quán tự nhập, ghép vào đầu số đơn (`Q7-261216-0042`).
 * 2–6 ký tự in hoa hoặc số, bắt đầu bằng chữ cái để không lẫn với ngày/SĐT khi tìm kiếm. Duy nhất trong một tổ chức.
 * Phải khớp `stores_code_format_check` trong DB.
 */
export const STORE_CODE_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/

export const STORE_CODE_FORMAT_MESSAGE = 'Mã cửa hàng gồm 2–6 chữ cái hoặc số, bắt đầu bằng chữ cái'
export const STORE_CODE_REQUIRED_MESSAGE = 'Cần nhập mã cửa hàng'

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

/** Tên cửa hàng kèm mã khi có (`Q7 · Quán Quận 7`); chưa có mã thì chỉ có tên. */
export function storeLabel(store: { name: string, code: string | null }): string {
  return store.code ? `${store.code} · ${store.name}` : store.name
}

/**
 * Ô "Mã cửa hàng": chuẩn hóa trước khi kiểm tra định dạng, chỉ báo một lỗi (trống hoặc sai định dạng).
 * Dùng chung cho onboarding (bắt buộc) và cài đặt (xóa mã là gửi `null`, không gửi chuỗi rỗng).
 */
export const storeCodeSchema = z.string()
  .transform(normalizeStoreCode)
  .superRefine((value, ctx) => {
    if (!value) ctx.addIssue({ code: 'custom', message: STORE_CODE_REQUIRED_MESSAGE })
    else if (!isStoreCode(value)) ctx.addIssue({ code: 'custom', message: STORE_CODE_FORMAT_MESSAGE })
  })
