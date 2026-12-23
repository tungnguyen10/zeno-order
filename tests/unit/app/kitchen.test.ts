import { describe, expect, it } from 'vitest'
import type { BoardOrder, BoardOrderItem } from '../../../shared/types/orders'
import { aggregateItems, kitchenActions, mergeKitchenQueue, waitLabel, waitLevel, WAIT_LATE_MIN, WAIT_WARN_MIN } from '../../../app/utils/kitchen'

const NOW = Date.parse('2026-12-11T10:00:00Z')
const ago = (minutes: number, seconds = 0) => new Date(NOW - minutes * 60_000 - seconds * 1000).toISOString()

const item = (over: Partial<BoardOrderItem> = {}): BoardOrderItem => ({
  id: 'i', name: 'Trà đào', qty: 1, options: [], note: null, unitPriceVnd: 25_000, lineTotalVnd: 25_000, ...over,
})
const order = (over: Partial<BoardOrder> = {}): BoardOrder => ({
  id: 'o1', publicCode: 'AAA111', status: 'NEW', fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: null, customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null,
  totalVnd: 25_000, createdAt: ago(1), items: [item()], ...over,
})

describe('waitLevel', () => {
  it('uses the agreed thresholds: yellow from 5 minutes, red from 10', () => {
    expect([WAIT_WARN_MIN, WAIT_LATE_MIN]).toEqual([5, 10])
    expect(waitLevel(ago(0), NOW)).toBe('ok')
    expect(waitLevel(ago(4, 59), NOW)).toBe('ok')
    expect(waitLevel(ago(5), NOW)).toBe('warn')
    expect(waitLevel(ago(9, 59), NOW)).toBe('warn')
    expect(waitLevel(ago(10), NOW)).toBe('late')
    expect(waitLevel(ago(120), NOW)).toBe('late')
  })

  it('treats a clock that is slightly behind the server as just received', () => {
    expect(waitLevel(new Date(NOW + 30_000).toISOString(), NOW)).toBe('ok')
    expect(waitLabel(new Date(NOW + 30_000).toISOString(), NOW)).toBe('Vừa nhận')
  })
})

describe('waitLabel', () => {
  it('says the elapsed minutes in words, not only by colour', () => {
    expect(waitLabel(ago(0, 30), NOW)).toBe('Vừa nhận')
    expect(waitLabel(ago(7, 20), NOW)).toBe('Chờ 7 phút')
  })
})

describe('mergeKitchenQueue', () => {
  it('puts the longest-waiting order first across both lists', () => {
    const merged = mergeKitchenQueue(
      [order({ id: 'new-late', createdAt: ago(2) }), order({ id: 'new-old', createdAt: ago(8) })],
      [order({ id: 'doing', status: 'PREPARING', createdAt: ago(5) })],
    )
    expect(merged.map(o => o.id)).toEqual(['new-old', 'doing', 'new-late'])
  })

  it('drops an order that appears in both lists mid-transition, keeping the later list', () => {
    const merged = mergeKitchenQueue([order({ id: 'x', status: 'NEW' })], [order({ id: 'x', status: 'PREPARING' })])
    expect(merged).toHaveLength(1)
    expect(merged[0]!.status).toBe('PREPARING')
  })

  it('breaks ties by id so the list does not jump between refreshes', () => {
    const t = ago(3)
    const merged = mergeKitchenQueue([order({ id: 'b', createdAt: t }), order({ id: 'a', createdAt: t })], [])
    expect(merged.map(o => o.id)).toEqual(['a', 'b'])
  })

  it('does not modify its inputs', () => {
    const list = [order({ id: 'b', createdAt: ago(1) }), order({ id: 'a', createdAt: ago(9) })]
    mergeKitchenQueue(list, [])
    expect(list.map(o => o.id)).toEqual(['b', 'a'])
  })
})

describe('aggregateItems', () => {
  it('adds up the same dish with the same options across orders', () => {
    const totals = aggregateItems([
      order({ id: 'a', items: [item({ name: 'Trà đào', qty: 2, options: ['Ít đường', 'Thêm đào'] })] }),
      order({ id: 'b', items: [item({ name: 'Trà đào', qty: 1, options: ['Thêm đào', 'Ít đường'] }), item({ name: 'Bánh mì', qty: 4 })] }),
    ])
    expect(totals).toEqual([
      { key: expect.any(String), name: 'Bánh mì', options: [], qty: 4 },
      { key: expect.any(String), name: 'Trà đào', options: ['Ít đường', 'Thêm đào'], qty: 3 },
    ])
  })

  it('keeps different option sets apart and ignores per-line notes when grouping', () => {
    const totals = aggregateItems([order({
      items: [
        item({ name: 'Cà phê', qty: 1, options: ['Đá'], note: 'ít ngọt' }),
        item({ name: 'Cà phê', qty: 1, options: ['Đá'], note: null }),
        item({ name: 'Cà phê', qty: 1, options: ['Nóng'] }),
      ],
    })])
    expect(totals.map(t => [t.name, t.options, t.qty])).toEqual([['Cà phê', ['Đá'], 2], ['Cà phê', ['Nóng'], 1]])
  })

  it('does not merge a name with an option that merely looks like part of it', () => {
    const totals = aggregateItems([order({ items: [item({ name: 'A', options: ['B'] }), item({ name: 'A B', options: [] })] })])
    expect(totals).toHaveLength(2)
  })

  it('sorts by quantity, then name, and is empty for no orders', () => {
    expect(aggregateItems([])).toEqual([])
    const totals = aggregateItems([order({ items: [item({ name: 'Trà', qty: 2 }), item({ name: 'Bánh', qty: 2 }), item({ name: 'Cà phê', qty: 5 })] })])
    expect(totals.map(t => t.name)).toEqual(['Cà phê', 'Bánh', 'Trà'])
  })
})

describe('kitchenActions', () => {
  it('lets a new order be started, or finished straight away', () => {
    expect(kitchenActions(order({ status: 'NEW' }))).toEqual([
      { nextStatus: 'PREPARING', label: 'Bắt đầu làm', primary: true },
      { nextStatus: 'READY', label: 'Xong luôn', primary: false },
    ])
  })

  it('lets an order in progress be marked done', () => {
    expect(kitchenActions(order({ status: 'PREPARING' }))).toEqual([{ nextStatus: 'READY', label: 'Đã xong', primary: true }])
  })

  it.each(['READY', 'DELIVERING', 'COMPLETED', 'CANCELLED', 'AWAITING_PAYMENT'] as const)('has nothing for %s: handing over belongs to the orders page', (status) => {
    expect(kitchenActions(order({ status }))).toEqual([])
  })
})
