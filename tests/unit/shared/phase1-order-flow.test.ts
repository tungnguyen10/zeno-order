import { describe, expect, it } from 'vitest'
import { canCompleteWithCash, canGuestCancel } from '../../../shared/order-flow'
import { guestCancelSchema, statusChangeSchema } from '../../../shared/schemas/orders'

describe('canCompleteWithCash', () => {
  const cod = { paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID' } as const

  it('offers one-tap collect-and-complete on the step that completes an unpaid COD order', () => {
    expect(canCompleteWithCash({ ...cod, status: 'READY', fulfillmentType: 'PICKUP' })).toBe(true)
    expect(canCompleteWithCash({ ...cod, status: 'READY', fulfillmentType: 'DINE_IN' })).toBe(true)
    expect(canCompleteWithCash({ ...cod, status: 'DELIVERING', fulfillmentType: 'DELIVERY' })).toBe(true)
  })

  it('stays off before the final step, once paid, and for bank transfers', () => {
    expect(canCompleteWithCash({ ...cod, status: 'READY', fulfillmentType: 'DELIVERY' })).toBe(false)
    expect(canCompleteWithCash({ ...cod, status: 'PREPARING', fulfillmentType: 'PICKUP' })).toBe(false)
    expect(canCompleteWithCash({ ...cod, paymentStatus: 'PAID', status: 'READY', fulfillmentType: 'PICKUP' })).toBe(false)
    expect(canCompleteWithCash({ paymentMethod: 'BANK_QR', paymentStatus: 'PAID', status: 'READY', fulfillmentType: 'PICKUP' })).toBe(false)
  })
})

describe('canGuestCancel', () => {
  it('allows only before the kitchen starts and before any money is recorded', () => {
    expect(canGuestCancel({ status: 'NEW', paymentStatus: 'UNPAID' })).toBe(true)
    expect(canGuestCancel({ status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' })).toBe(true)
    expect(canGuestCancel({ status: 'NEW', paymentStatus: 'PAID' })).toBe(false)
    expect(canGuestCancel({ status: 'AWAITING_PAYMENT', paymentStatus: 'REVIEW_REQUIRED' })).toBe(false)
    expect(canGuestCancel({ status: 'PREPARING', paymentStatus: 'UNPAID' })).toBe(false)
    expect(canGuestCancel({ status: 'CANCELLED', paymentStatus: 'UNPAID' })).toBe(false)
  })
})

describe('phase 1 order schemas', () => {
  it('accepts collectCash only when completing', () => {
    expect(statusChangeSchema.safeParse({ expectedStatus: 'READY', nextStatus: 'COMPLETED', collectCash: true }).success).toBe(true)
    expect(statusChangeSchema.safeParse({ expectedStatus: 'NEW', nextStatus: 'PREPARING', collectCash: true }).success).toBe(false)
    expect(statusChangeSchema.safeParse({ expectedStatus: 'NEW', nextStatus: 'PREPARING' }).success).toBe(true)
  })

  it('lets guests cancel only from NEW or AWAITING_PAYMENT', () => {
    expect(guestCancelSchema.safeParse({ expectedStatus: 'NEW' }).success).toBe(true)
    expect(guestCancelSchema.safeParse({ expectedStatus: 'AWAITING_PAYMENT' }).success).toBe(true)
    expect(guestCancelSchema.safeParse({ expectedStatus: 'PREPARING' }).success).toBe(false)
  })
})
