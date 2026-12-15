import { describe, expect, it } from 'vitest'
import { CANCELLED_BY_LABELS, cancelledByFromEvent } from '#shared/order-flow'
import { guestCancelSchema, orderSearchQuerySchema } from '#shared/schemas/orders'

describe('cancelledByFromEvent', () => {
  it('reads the auto-cancel event as the system', () => {
    expect(cancelledByFromEvent({ eventType: 'AUTO_CANCELLED_UNPAID', metadata: { reason: 'PAYMENT_TIMEOUT' } })).toBe('SYSTEM')
  })

  it('splits guest cancels by intent, treating a missing or unknown intent as a plain cancel', () => {
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: { by: 'GUEST', intent: 'EDIT' } })).toBe('GUEST_EDIT')
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: { by: 'GUEST', intent: 'CANCEL' } })).toBe('GUEST_CANCEL')
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: { by: 'GUEST' } })).toBe('GUEST_CANCEL')
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: { by: 'GUEST', intent: 'x' } })).toBe('GUEST_CANCEL')
  })

  it('treats any other cancel as the shop', () => {
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: { reason: 'Hết món' } })).toBe('STAFF')
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: null })).toBe('STAFF')
    expect(cancelledByFromEvent({ eventType: 'CANCELLED', metadata: 'not an object' })).toBe('STAFF')
  })

  it('has a Vietnamese label for every value', () => {
    expect(CANCELLED_BY_LABELS).toEqual({
      GUEST_CANCEL: 'Khách hủy',
      GUEST_EDIT: 'Khách sửa đơn',
      STAFF: 'Quán hủy',
      SYSTEM: 'Tự hủy quá hạn thanh toán',
    })
  })
})

describe('guestCancelSchema intent', () => {
  it('accepts CANCEL, EDIT or no intent and rejects anything else', () => {
    expect(guestCancelSchema.parse({ expectedStatus: 'NEW' })).toEqual({ expectedStatus: 'NEW' })
    expect(guestCancelSchema.parse({ expectedStatus: 'NEW', intent: 'EDIT' }).intent).toBe('EDIT')
    expect(guestCancelSchema.safeParse({ expectedStatus: 'NEW', intent: 'REFUND' }).success).toBe(false)
  })
})

describe('orderSearchQuerySchema', () => {
  it('trims, defaults to empty and caps the length', () => {
    expect(orderSearchQuerySchema.parse({ q: '  Hùng ' })).toEqual({ q: 'Hùng' })
    expect(orderSearchQuerySchema.parse({})).toEqual({ q: '' })
    expect(orderSearchQuerySchema.safeParse({ q: 'a'.repeat(65) }).success).toBe(false)
  })
})
