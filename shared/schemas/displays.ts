import { z } from 'zod'

/** TV bếp (ba cột như màn bếp) hoặc TV bảng món cho khách trong quán (thực đơn, đơn của các bàn, mã QR). */
export const DISPLAY_KINDS = ['KITCHEN', 'MENU'] as const
export type DisplayKind = (typeof DISPLAY_KINDS)[number]

export const DISPLAY_KIND_LABELS: Record<DisplayKind, string> = { KITCHEN: 'TV bếp', MENU: 'TV bảng món cho khách' }

/** Link còn dùng tối đa mỗi cửa hàng: đủ cho vài TV, chặn tạo tràn lan. */
export const DISPLAY_LINK_LIMIT = 10

export const createDisplayLinkSchema = z.object({
  kind: z.enum(DISPLAY_KINDS),
  name: z.string().trim().min(1, 'Nhập tên cho TV').max(40, 'Tên tối đa 40 ký tự').optional(),
}).strict()
export type CreateDisplayLinkInput = z.output<typeof createDisplayLinkSchema>
