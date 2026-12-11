import { describe, expect, it } from 'vitest'
import { buildOrderFlags, flagLabel, LARGE_ORDER_QTY, LARGE_ORDER_VND, PHONE_CANCELS_MIN, TABLE_MULTI_MIN, type FlagInput } from '../../../shared/order-flags'

const base: FlagInput = { status: 'NEW', totalVnd: 50_000, quantity: 2, tableOpenOrders: null, phoneCancelsToday: null }

describe('buildOrderFlags', () => {
  it('uses the agreed thresholds', () => {
    expect([LARGE_ORDER_VND, LARGE_ORDER_QTY, TABLE_MULTI_MIN, PHONE_CANCELS_MIN]).toEqual([1_000_000, 30, 2, 2])
  })

  it('flags nothing for an ordinary order', () => {
    expect(buildOrderFlags(base)).toEqual([])
    expect(buildOrderFlags({ ...base, tableOpenOrders: 1, phoneCancelsToday: 1 })).toEqual([])
    expect(buildOrderFlags({ ...base, tableOpenOrders: 0, phoneCancelsToday: 0 })).toEqual([])
  })

  it('flags a table with two or more open orders, with the count', () => {
    expect(buildOrderFlags({ ...base, tableOpenOrders: 2 })).toEqual([{ kind: 'TABLE_MULTI', count: 2 }])
    expect(buildOrderFlags({ ...base, tableOpenOrders: 3 })).toEqual([{ kind: 'TABLE_MULTI', count: 3 }])
  })

  it('flags a phone that cancelled twice today', () => {
    expect(buildOrderFlags({ ...base, phoneCancelsToday: 2 })).toEqual([{ kind: 'PHONE_CANCELS', count: 2 }])
  })

  it.each([
    ['999.999đ and 29 portions', { totalVnd: LARGE_ORDER_VND - 1, quantity: LARGE_ORDER_QTY - 1 }, false],
    ['exactly 1.000.000đ', { totalVnd: LARGE_ORDER_VND, quantity: 1 }, true],
    ['exactly 30 portions', { totalVnd: 10_000, quantity: LARGE_ORDER_QTY }, true],
  ])('large order: %s', (_label, over, large) => {
    expect(buildOrderFlags({ ...base, ...over }).some(flag => flag.kind === 'LARGE_ORDER')).toBe(large)
  })

  it('can raise several flags at once, in a stable order', () => {
    expect(buildOrderFlags({ ...base, totalVnd: 2_000_000, tableOpenOrders: 3, phoneCancelsToday: 4 }).map(flag => flag.kind))
      .toEqual(['TABLE_MULTI', 'PHONE_CANCELS', 'LARGE_ORDER'])
  })

  it.each(['AWAITING_PAYMENT', 'COMPLETED', 'CANCELLED'] as const)('never flags a %s order: the kitchen has nothing left to do', (status) => {
    expect(buildOrderFlags({ ...base, status, totalVnd: 5_000_000, tableOpenOrders: 5, phoneCancelsToday: 5 })).toEqual([])
  })

  it.each(['NEW', 'PREPARING', 'READY', 'DELIVERING'] as const)('flags a %s order', (status) => {
    expect(buildOrderFlags({ ...base, status, totalVnd: 5_000_000 })).toEqual([{ kind: 'LARGE_ORDER' }])
  })
})

describe('flagLabel', () => {
  it('says what to watch for in Vietnamese', () => {
    expect(flagLabel({ kind: 'TABLE_MULTI', count: 3 })).toBe('Bàn có 3 đơn')
    expect(flagLabel({ kind: 'PHONE_CANCELS', count: 2 })).toBe('SĐT đã hủy 2 lần')
    expect(flagLabel({ kind: 'LARGE_ORDER' })).toBe('Đơn lớn')
  })
})
