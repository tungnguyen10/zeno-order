import { describe, expect, it } from 'vitest'
import type { BoardOrder } from '../../../shared/types/orders'
import { withCups, type LooseBoardOrder } from '../../support/board-fixtures'
import {
  aggregateItems, cupAriaLabel, cupProgressLabel, itemsLine, kitchenActions, masonryColumns, mergeKitchenQueue, splitDone, ticketWeight, waitLabel, waitLevel, DONE_RECENT_MIN, FINISH_WHOLE_ORDER_LABEL, WAIT_LATE_MIN, WAIT_WARN_MIN,
} from '../../../app/utils/kitchen'

const NOW = Date.parse('2026-12-11T10:00:00Z')
const ago = (minutes: number, seconds = 0) => new Date(NOW - minutes * 60_000 - seconds * 1000).toISOString()

type LooseItem = LooseBoardOrder['items'][number]
const item = (over: Partial<LooseItem> = {}): LooseItem => ({
  id: 'i', name: 'Trà đào', qty: 1, options: [], note: null, unitPriceVnd: 25_000, lineTotalVnd: 25_000, ...over,
})
const order = (over: Partial<LooseBoardOrder> = {}): BoardOrder => withCups({
  id: 'o1', publicCode: 'AAA111', orderNumber: '261211-0042', dailyNumber: 42, status: 'NEW', fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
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

  it('counts only cups still to make: done cups come off, a line with every cup done drops out', () => {
    const totals = aggregateItems([
      order({
        id: 'a',
        items: [
          item({ id: 'a1', name: 'Trà đào', qty: 3, cups: [{ cupNo: 1, done: true }, { cupNo: 2, done: false }, { cupNo: 3, done: true }] }),
          item({ id: 'a2', name: 'Bạc xỉu', qty: 1, cups: [{ cupNo: 4, done: true }] }),
        ],
      }),
      order({ id: 'b', items: [item({ id: 'b1', name: 'Trà đào', qty: 2 })] }),
    ])
    expect(totals.map(t => [t.name, t.qty])).toEqual([['Trà đào', 3]])
  })

  it('sorts by quantity, then name, and is empty for no orders', () => {
    expect(aggregateItems([])).toEqual([])
    const totals = aggregateItems([order({ items: [item({ name: 'Trà', qty: 2 }), item({ name: 'Bánh', qty: 2 }), item({ name: 'Cà phê', qty: 5 })] })])
    expect(totals.map(t => t.name)).toEqual(['Cà phê', 'Bánh', 'Trà'])
  })
})

describe('kitchenActions', () => {
  it('lets a new order be started, or finished whole while cups are still open', () => {
    expect(FINISH_WHOLE_ORDER_LABEL).toBe('Xong cả đơn')
    expect(kitchenActions(order({ status: 'NEW' }))).toEqual([
      { nextStatus: 'PREPARING', label: 'Bắt đầu làm', primary: true },
      { nextStatus: 'READY', label: 'Xong cả đơn', primary: false },
    ])
  })

  it('lets an order in progress be finished whole while cups are still open', () => {
    expect(kitchenActions(order({ status: 'PREPARING', cupsDone: 2, cupsTotal: 5 }))).toEqual([{ nextStatus: 'READY', label: 'Xong cả đơn', primary: true }])
  })

  it('keeps the usual labels once no cup is left open', () => {
    expect(kitchenActions(order({ status: 'NEW', cupsDone: 0, cupsTotal: 0 })).map(a => a.label)).toEqual(['Bắt đầu làm', 'Xong luôn'])
    expect(kitchenActions(order({ status: 'PREPARING', cupsDone: 5, cupsTotal: 5 })).map(a => a.label)).toEqual(['Đã xong'])
  })

  it.each(['READY', 'DELIVERING', 'COMPLETED', 'CANCELLED', 'AWAITING_PAYMENT'] as const)('has nothing for %s: handing over belongs to the orders page', (status) => {
    expect(kitchenActions(order({ status }))).toEqual([])
  })
})

describe('cup labels', () => {
  it('reads a cup by its code, the dish and whether it is done', () => {
    expect(cupAriaLabel(42, 3, 'Trà vải', false)).toBe('Ly 0042-3, Trà vải, chưa xong')
    expect(cupAriaLabel(1234, 12, 'Bạc xỉu', true)).toBe('Ly 1234-12, Bạc xỉu, đã xong')
  })

  it('says the progress in words', () => {
    expect(cupProgressLabel({ cupsDone: 3, cupsTotal: 5 })).toBe('3/5 ly xong')
  })
})

describe('itemsLine', () => {
  it('sums up a done order on one line', () => {
    expect(itemsLine(order({ items: [item({ qty: 2 }), item({ id: 'j', name: 'Bạc xỉu' })] }))).toBe('2× Trà đào · 1× Bạc xỉu')
    expect(itemsLine({ items: [] })).toBe('')
  })
})

describe('splitDone', () => {
  it('keeps orders done in the last 15 minutes and folds the older ones, in the given order', () => {
    const orders = [
      { id: 'a', readyAt: ago(DONE_RECENT_MIN + 5) },
      { id: 'b', readyAt: ago(DONE_RECENT_MIN, 0) },
      { id: 'c', readyAt: ago(DONE_RECENT_MIN - 1, 59) },
      { id: 'd', readyAt: ago(0) },
    ]
    const { recent, older } = splitDone(orders, NOW)
    expect(recent.map(o => o.id)).toEqual(['c', 'd'])
    expect(older.map(o => o.id)).toEqual(['a', 'b'])
  })

  it('never hides an order without a usable done time', () => {
    const { recent, older } = splitDone([{ id: 'a' }, { id: 'b', readyAt: 'not a date' }] as { id: string, readyAt?: string }[], NOW)
    expect(recent).toHaveLength(2)
    expect(older).toHaveLength(0)
  })
})

describe('masonryColumns', () => {
  it('deals equal tickets left to right so the oldest stay on the top row', () => {
    expect(masonryColumns([1, 2, 3, 4, 5], 3)).toEqual([[1, 4], [2, 5], [3]])
  })

  it('puts the next ticket under the shortest column', () => {
    const weights: Record<string, number> = { a: 10, b: 2, c: 2, d: 2 }
    expect(masonryColumns(['a', 'b', 'c', 'd'], 2, id => weights[id]!)).toEqual([['a'], ['b', 'c', 'd']])
  })

  it('falls back to one column', () => {
    expect(masonryColumns([1, 2], 0)).toEqual([[1, 2]])
    expect(masonryColumns([], 2)).toEqual([[], []])
  })
})

describe('ticketWeight', () => {
  it('grows with lines, notes and options, and the compact layout counts options inline', () => {
    const small = order({ items: [item()] })
    const big = order({ notes: 'ít ngọt', items: [item({ options: ['L'], note: 'ít đá' }), item({ id: 'j' })] })
    expect(ticketWeight(big)).toBeGreaterThan(ticketWeight(small))
    expect(ticketWeight(big, true)).toBe(ticketWeight(big) - 1)
  })
})
