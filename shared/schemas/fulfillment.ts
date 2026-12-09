import { z } from 'zod'
import { hasChange, nameField, NO_CHANGE, positionSchema, vndSchema } from './common'

export const updateFulfillmentInputSchema = z.object({
  dineInEnabled: z.boolean().optional(),
  pickupEnabled: z.boolean().optional(),
  deliveryEnabled: z.boolean().optional(),
}).refine(hasChange, NO_CHANGE)
export type UpdateFulfillmentInput = z.output<typeof updateFulfillmentInputSchema>

export const MAX_WARDS_PER_ZONE = 200

const wardCodesSchema = z
  .array(z.string().regex(/^\d{1,8}$/, 'Mã phường/xã không hợp lệ'))
  .max(MAX_WARDS_PER_ZONE, `Tối đa ${MAX_WARDS_PER_ZONE} phường/xã mỗi khu vực`)
  .refine(codes => new Set(codes).size === codes.length, 'Phường/xã bị chọn trùng')

export const createZoneInputSchema = z.object({
  name: nameField(60).optional(),
  feeVnd: vndSchema,
  wardCodes: wardCodesSchema.optional(),
}).refine(
  value => value.name !== undefined || (value.wardCodes?.length ?? 0) > 0,
  { path: ['name'], message: 'Nhập tên khu vực hoặc chọn phường/xã' },
)
export type CreateZoneInput = z.output<typeof createZoneInputSchema>

export const updateZoneInputSchema = z.object({
  name: nameField(60).optional(),
  feeVnd: vndSchema.optional(),
  active: z.boolean().optional(),
  position: positionSchema.optional(),
  wardCodes: wardCodesSchema.optional(),
}).refine(hasChange, NO_CHANGE)
export type UpdateZoneInput = z.output<typeof updateZoneInputSchema>
