/**
 * Danh sách đơn đã tự in (phiếu bếp, tem ly), lưu ở `localStorage` để dùng chung giữa các tab của một thiết bị:
 * khi khóa tự in chuyển sang tab khác, tab mới không in lại đơn tab cũ đã in. Mỗi mục hết hạn sau 24 giờ.
 * Không dùng `sessionStorage` vì mỗi tab có `sessionStorage` riêng.
 */
export type AutoPrintKind = 'ticket' | 'labels'
export type PrintedRegistry = Record<string, number>

export const AUTO_PRINT_TTL_MS = 24 * 60 * 60 * 1000
const STORAGE_KEY = 'zeno:autoprint:printed'

export function autoPrintKey(kind: AutoPrintKind, orderId: string): string {
  return `${kind}:${orderId}`
}

/** Đọc danh sách đã lưu, bỏ mục hỏng hoặc quá 24 giờ. */
export function parseRegistry(raw: string | null, now: number): PrintedRegistry {
  if (!raw) return {}
  let data: unknown
  try {
    data = JSON.parse(raw)
  }
  catch {
    return {}
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  const fresh: PrintedRegistry = {}
  for (const [key, at] of Object.entries(data)) {
    if (typeof at === 'number' && now - at < AUTO_PRINT_TTL_MS && at <= now + 60_000) fresh[key] = at
  }
  return fresh
}

export function readPrinted(now = Date.now()): PrintedRegistry {
  try {
    return parseRegistry(localStorage.getItem(STORAGE_KEY), now)
  }
  catch {
    return {}
  }
}

export function wasPrinted(key: string, now = Date.now()): boolean {
  return key in readPrinted(now)
}

/** Ghi nhận đã in (trước khi in, để hai lượt polling sát nhau không in đúp); dọn mục cũ cùng lúc. */
export function markPrinted(key: string, now = Date.now()): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readPrinted(now), [key]: now }))
  }
  catch {
    // Storage unavailable: worst case one extra print after a tab hand-over.
  }
}
