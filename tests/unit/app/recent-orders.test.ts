import { describe, expect, it } from 'vitest'
import { addRecentOrder, parseRecentOrders, recentForStore, recentOrderLabel, type RecentOrder } from '../../../app/utils/recent-orders'

const HOUR = 3_600_000
const NOW = Date.parse('2026-10-31T12:00:00Z')

const entry = (over: Partial<RecentOrder> = {}): RecentOrder => ({
  token: 't1',
  publicCode: 'AB23CD',
  storeSlug: 'tra-sua-may',
  storeName: 'Trà sữa Mây',
  totalVnd: 70_000,
  createdAt: new Date(NOW).toISOString(),
  items: [],
  ...over,
})

describe('addRecentOrder', () => {
  it('puts the newest first and drops a duplicate token', () => {
    const list = addRecentOrder(addRecentOrder([], entry({ token: 'a' })), entry({ token: 'b' }))
    expect(list.map(item => item.token)).toEqual(['b', 'a'])
    expect(addRecentOrder(list, entry({ token: 'a', totalVnd: 1 })).map(item => item.token)).toEqual(['a', 'b'])
  })

  it('keeps at most 20 orders', () => {
    let list: RecentOrder[] = []
    for (let i = 0; i < 25; i++) list = addRecentOrder(list, entry({ token: `t${i}` }))
    expect(list).toHaveLength(20)
    expect(list[0]!.token).toBe('t24')
  })
})

describe('recentForStore', () => {
  it('returns only this store, only recent orders', () => {
    const list = [
      entry({ token: 'old', createdAt: new Date(NOW - 49 * HOUR).toISOString() }),
      entry({ token: 'other', storeSlug: 'quan-khac' }),
      entry({ token: 'fresh', createdAt: new Date(NOW - 2 * HOUR).toISOString() }),
    ]
    expect(recentForStore(list, 'tra-sua-may', NOW).map(item => item.token)).toEqual(['fresh'])
  })
})

describe('parseRecentOrders', () => {
  it.each([null, '', 'not json', '{"a":1}', '[{"token":1}]'])('returns [] for %j', (raw) => {
    expect(parseRecentOrders(raw)).toEqual([])
  })

  it('round-trips valid data and drops malformed entries', () => {
    const raw = JSON.stringify([entry(), { token: 5 }, entry({ token: 't2' })])
    expect(parseRecentOrders(raw).map(item => item.token)).toEqual(['t1', 't2'])
  })

  it('defaults items to [] for entries saved before re-order existed', () => {
    const { items: _omit, ...legacy } = entry()
    const parsed = parseRecentOrders(JSON.stringify([legacy]))
    expect(parsed).toHaveLength(1)
    expect(parsed[0]!.items).toEqual([])
  })

  it('keeps a valid item snapshot and drops an entry whose item is malformed', () => {
    const good = entry({ token: 'g', items: [{ productId: 'p1', name: 'Trà', optionValueIds: ['v1'], quantity: 2, note: '' }] })
    const bad = entry({ token: 'b', items: [{ productId: '', name: 'x', optionValueIds: [], quantity: 0, note: '' }] as never })
    const parsed = parseRecentOrders(JSON.stringify([good, bad]))
    expect(parsed.map(item => item.token)).toEqual(['g'])
    expect(parsed[0]!.items[0]).toMatchObject({ productId: 'p1', quantity: 2 })
  })

  it('keeps the dine-in table token and still loads entries saved before it existed', () => {
    const atTable = entry({ token: 'tb', tableToken: 'tok_A-1' })
    const parsed = parseRecentOrders(JSON.stringify([atTable, entry({ token: 'old' })]))
    expect(parsed.map(item => item.token)).toEqual(['tb', 'old'])
    expect(parsed[0]!.tableToken).toBe('tok_A-1')
    expect(parsed[1]).not.toHaveProperty('tableToken')
  })

  it('drops an entry whose table token is empty or absurdly long', () => {
    const raw = JSON.stringify([entry({ token: 'a', tableToken: '' }), entry({ token: 'b', tableToken: 'x'.repeat(129) }), entry({ token: 'c' })])
    expect(parseRecentOrders(raw).map(item => item.token)).toEqual(['c'])
  })
})

describe('order number in recent orders', () => {
  it('keeps the order number and still reads entries saved before it existed', () => {
    const raw = JSON.stringify([entry({ token: 'new', orderNumber: '261214-0042' }), entry({ token: 'old' }), entry({ token: 'bad', orderNumber: 'x' })])
    const list = parseRecentOrders(raw)
    expect(list.map(item => [item.token, item.orderNumber])).toEqual([['new', '261214-0042'], ['old', undefined]])
  })

  it('keeps order numbers that carry a store code and drops malformed ones', () => {
    const raw = JSON.stringify([
      entry({ token: 'coded', orderNumber: 'Q7-261216-0042' }),
      entry({ token: 'long', orderNumber: 'HN0001-261216-10000' }),
      entry({ token: 'lower', orderNumber: 'q7-261216-0042' }),
      entry({ token: 'digit-first', orderNumber: '7Q-261216-0042' }),
    ])
    expect(parseRecentOrders(raw).map(item => [item.token, item.orderNumber])).toEqual([
      ['coded', 'Q7-261216-0042'],
      ['long', 'HN0001-261216-10000'],
    ])
    expect(recentOrderLabel(entry({ orderNumber: 'Q7-261216-0042' }))).toBe('Q7-261216-0042')
  })

  it('labels with the order number, falling back to the old code', () => {
    expect(recentOrderLabel(entry({ orderNumber: '261214-0042' }))).toBe('261214-0042')
    expect(recentOrderLabel(entry())).toBe('#AB23CD')
  })
})
