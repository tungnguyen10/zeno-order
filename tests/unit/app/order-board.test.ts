import { describe, expect, it } from 'vitest'
import type { BoardOrder } from '../../../shared/types/orders'
import { applyCupDone, applyStatus, cupKey, detectNewOrderIds, emptyCounts, mergePage, shiftCounts } from '../../../app/utils/order-board'
import { withCups } from '../../support/board-fixtures'

const order = (id: string, status: BoardOrder['status'] = 'NEW'): BoardOrder => ({
  id, publicCode: id.toUpperCase(), status, fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID',
  latePayment: false, tableName: null, customerName: null, customerPhone: null, address: null, notes: null,
  totalVnd: 10_000, createdAt: '2026-11-01T00:00:00.000Z', items: [],
})

describe('detectNewOrderIds', () => {
  it('returns nothing on the first load (seen === null)', () => {
    expect(detectNewOrderIds(null, ['a', 'b'])).toEqual([])
  })

  it('returns only ids not seen before', () => {
    expect(detectNewOrderIds(new Set(['a']), ['a', 'b', 'c'])).toEqual(['b', 'c'])
    expect(detectNewOrderIds(new Set(['a', 'b']), ['a'])).toEqual([])
  })

  it('treats an order that re-enters the new queue (payment arrived) as new', () => {
    expect(detectNewOrderIds(new Set(['a']), ['a', 'paid-late'])).toEqual(['paid-late'])
  })
})

describe('applyStatus', () => {
  it('removes the card when the next status belongs to another tab', () => {
    expect(applyStatus([order('a'), order('b')], 'a', 'PREPARING', 'new').map(o => o.id)).toEqual(['b'])
  })

  it('keeps and updates the card when the tab is unchanged (READY → DELIVERING stays in "ready")', () => {
    const result = applyStatus([order('a', 'READY')], 'a', 'DELIVERING', 'ready')
    expect(result).toHaveLength(1)
    expect(result[0]!.status).toBe('DELIVERING')
  })
})

describe('shiftCounts', () => {
  it('moves one unit between tabs and never goes negative', () => {
    const base = { ...emptyCounts(), new: 2 }
    expect(shiftCounts(base, 'NEW', 'PREPARING')).toEqual({ ...emptyCounts(), new: 1, doing: 1 })
    expect(shiftCounts(emptyCounts(), 'NEW', 'PREPARING')).toEqual({ ...emptyCounts(), doing: 1 })
  })

  it('does not count the "other" tab and ignores same-tab moves', () => {
    const base = { ...emptyCounts(), ready: 1 }
    expect(shiftCounts(base, 'READY', 'COMPLETED')).toEqual(emptyCounts())
    expect(shiftCounts(base, 'READY', 'DELIVERING')).toEqual(base)
  })
})

describe('mergePage', () => {
  it('appends only unseen orders, preserving order', () => {
    expect(mergePage([order('a'), order('b')], [order('b'), order('c')]).map(o => o.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('applyCupDone', () => {
  const twoLines = () => withCups({
    ...order('a', 'PREPARING'),
    orderNumber: '261211-0042', dailyNumber: 42,
    items: [
      { id: 'i1', name: 'Trà đào', qty: 2, options: [], note: null, unitPriceVnd: 1, lineTotalVnd: 2 },
      { id: 'i2', name: 'Bạc xỉu', qty: 1, options: [], note: null, unitPriceVnd: 1, lineTotalVnd: 1 },
    ],
  })

  it('ticks one cup and recounts the progress from the cups themselves', () => {
    const ticked = applyCupDone(applyCupDone(twoLines(), 3, true), 2, true)
    expect(ticked.items.map(item => item.cups)).toEqual([
      [{ cupNo: 1, done: false }, { cupNo: 2, done: true }],
      [{ cupNo: 3, done: true }],
    ])
    expect([ticked.cupsDone, ticked.cupsTotal]).toEqual([2, 3])
    expect(applyCupDone(ticked, 3, false).cupsDone).toBe(1)
  })

  it('leaves the order untouched for a cup it does not have, and never mutates its input', () => {
    const original = twoLines()
    expect(applyCupDone(original, 9, true)).toBe(original)
    applyCupDone(original, 1, true)
    expect(original.items[0]!.cups[0]!.done).toBe(false)
    expect(original.cupsDone).toBe(0)
  })

  it('keys a pending cup by order and cup number', () => {
    expect(cupKey('o1', 3)).toBe('o1#3')
  })
})
