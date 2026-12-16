import { z } from 'zod'
import { openingHoursSchema } from '../store-hours'
import { storeCodeSchema } from '../store-code'

export const RESERVED_SLUGS = [
  'admin', 'api', 'app', 'assets', 'auth', 'help', 'invite', 'login', 'logout', 'o', 'onboarding',
  's', 'settings', 'signup', 'static', 'support', 'www', 'zeno', '_nuxt',
] as const

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_SLUG = 40

export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, '')
}

export const slugSchema = z.string()
  .trim()
  .toLowerCase()
  .min(3, 'Đường dẫn cần ít nhất 3 ký tự')
  .max(MAX_SLUG, `Đường dẫn tối đa ${MAX_SLUG} ký tự`)
  .regex(SLUG_PATTERN, 'Chỉ dùng chữ thường không dấu, số và dấu gạch ngang')
  .refine(value => !(RESERVED_SLUGS as readonly string[]).includes(value), 'Đường dẫn này đã được hệ thống dùng')

const nameSchema = z.string().trim().min(2, 'Cần ít nhất 2 ký tự').max(80, 'Tối đa 80 ký tự')

export const onboardingInputSchema = z.object({
  orgName: nameSchema,
  storeName: nameSchema,
  storeSlug: slugSchema,
  /** Bắt buộc ở onboarding (Quyết định 12: không có mã mặc định, chủ quán tự nhập). */
  storeCode: storeCodeSchema,
})
export type OnboardingInput = z.output<typeof onboardingInputSchema>

// Accepts an ISO timestamp (temporary pause) or null (resume now); stored as a Date.
const pausedUntilSchema = z.union([
  z.null(),
  z.string().datetime({ offset: true }).transform(value => new Date(value)),
])

export const updateStoreInputSchema = z.object({
  name: nameSchema.optional(),
  /** null = xóa mã (chỉ được khi chưa có đơn mang mã đó). */
  code: storeCodeSchema.nullable().optional(),
  isAcceptingOrders: z.boolean().optional(),
  openingHours: openingHoursSchema.nullable().optional(),
  pausedUntil: pausedUntilSchema.optional(),
}).refine(value => Object.values(value).some(v => v !== undefined), 'Không có thay đổi nào')
export type UpdateStoreInput = z.output<typeof updateStoreInputSchema>

/** Nhân viên chỉ được tạm ngưng nhận đơn theo ba mức cố định (0 = mở lại); giờ mở cửa và cài đặt khác vẫn chỉ chủ quán. */
export const STORE_PAUSE_MINUTES = [0, 30, 60] as const
export const storePauseInputSchema = z.object({ minutes: z.union([z.literal(0), z.literal(30), z.literal(60)]) })
export type StorePauseInput = z.output<typeof storePauseInputSchema>
