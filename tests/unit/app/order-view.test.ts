import { describe, expect, it } from 'vitest'
import { describeEvent, formatDateTime, orderActionToast, orderPlaceLabel, paymentTone } from '../../../app/utils/order-view'

const event = (over: Partial<Parameters<typeof describeEvent>[0]>) => ({
  id: 'e', eventType: 'STATUS_CHANGED', fromState: null, toState: null, actorName: null, metadata: null, createdAt: '2026-10-31T08:20:00Z', ...over,
})

describe('orderActionToast', () => {
  it('turns STATUS_CONFLICT into a friendly warning', () => {
    expect(orderActionToast({ data: { code: 'STATUS_CONFLICT', message: 'x' } })).toMatchObject({ color: 'warning', title: 'Đơn vừa được người khác cập nhật' })
  })

  it('maps FORBIDDEN and passes other messages through', () => {
    expect(orderActionToast({ data: { code: 'FORBIDDEN', message: 'x' } })).toMatchObject({ color: 'error', title: 'Bạn không có quyền thực hiện thao tác này' })
    expect(orderActionToast({ data: { code: 'VALIDATION_FAILED', message: 'Nhập lý do hủy' } })).toMatchObject({ color: 'error', title: 'Nhập lý do hủy' })
    expect(orderActionToast(new TypeError('Failed to fetch'))).toMatchObject({ color: 'error', title: 'Không kết nối được máy chủ, vui lòng thử lại' })
  })
})

describe('paymentTone', () => {
  it.each([
    ['PAID', 'success'], ['UNPAID', 'warning'], ['PENDING', 'info'], ['REVIEW_REQUIRED', 'error'], ['REFUND_DUE', 'error'], ['REFUNDED', 'neutral'],
  ] as const)('%s → %s', (status, tone) => {
    expect(paymentTone(status)).toBe(tone)
  })
})

describe('describeEvent', () => {
  it('describes each event type', () => {
    expect(describeEvent(event({ toState: 'PREPARING' }))).toBe('Đang làm')
    expect(describeEvent(event({ eventType: 'CANCELLED', metadata: { reason: 'Hết nguyên liệu' } }))).toBe('Đã hủy — Hết nguyên liệu')
    expect(describeEvent(event({ eventType: 'PAYMENT_RECORDED' }))).toBe('Đã thu tiền mặt')
    expect(describeEvent(event({ eventType: 'CREATED' }))).toBe('Khách đặt đơn')
  })

  it('names the cup a kitchen tick was for', () => {
    expect(describeEvent(event({ eventType: 'ITEM_DONE', metadata: { cupNo: 3, itemId: 'i1' } }))).toBe('Xong ly 3')
    expect(describeEvent(event({ eventType: 'ITEM_UNDONE', metadata: { cupNo: 3, itemId: 'i1' } }))).toBe('Bỏ đánh dấu xong ly 3')
    expect(describeEvent(event({ eventType: 'ITEM_DONE', metadata: null }))).toBe('Xong ly')
  })
})

describe('formatDateTime', () => {
  it('renders Vietnam time', () => {
    const text = formatDateTime('2026-10-31T08:20:00Z')
    expect(text).toContain('15:20')
    expect(text).toContain('31/10')
  })
})

describe('orderPlaceLabel', () => {
  const base = { tableName: null, deliveryWardName: null, deliveryZoneName: null }
  it('names the table, the delivery ward (or zone), or just the fulfillment type', () => {
    expect(orderPlaceLabel({ ...base, fulfillmentType: 'DINE_IN', tableName: 'Bàn 5' })).toBe('Tại bàn · Bàn 5')
    expect(orderPlaceLabel({ ...base, fulfillmentType: 'DELIVERY', deliveryWardName: 'Bến Nghé', deliveryZoneName: 'Quận 1' })).toBe('Giao hàng · Bến Nghé')
    expect(orderPlaceLabel({ ...base, fulfillmentType: 'DELIVERY', deliveryZoneName: 'Quận 1' })).toBe('Giao hàng · Quận 1')
    expect(orderPlaceLabel({ ...base, fulfillmentType: 'PICKUP' })).toBe('Mang đi')
  })
})
