import { z } from 'zod'

export const confirmTransferSchema = z.object({ expectedPaymentStatus: z.literal('PENDING') })
export type ConfirmTransferInput = z.output<typeof confirmTransferSchema>
