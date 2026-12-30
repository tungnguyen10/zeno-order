import { and, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { checkoutInputSchema, type CheckoutBody } from '#shared/schemas/checkout'
import { toVnDate } from '#shared/vn-date'
import { closeDb, getDb } from '../../server/db/client'
import { orders, storeDailyCounters, stores } from '../../server/db/schema'
import { createOrder, type CreateOrderDeps } from '../../server/services/ordering/create-order'
import { allocateOrderNumber } from '../../server/services/ordering/daily-number'
import { insertRawOrder, insertRawOrders, openStore, pickupBody, seedMenu, type SeededMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { createStore, createTenant } from '../support/fixtures'

let tenant: Awaited<ReturnType<typeof createTenant>>
let menu: SeededMenu
let seq = 0

// Mỗi đơn một SĐT và một IP riêng để không chạm giới hạn đơn mở theo SĐT hay rate limit theo IP.
const nextBody = (m: SeededMenu, over: Partial<CheckoutBody> = {}) => {
  seq++
  return pickupBody(m, { customer: { name: 'Lan', phone: `0912${String(seq).padStart(6, '0')}` }, ...over })
}
const place = (body: CheckoutBody, slug = tenant.store.slug, deps?: CreateOrderDeps) =>
  createOrder(getDb(), { slug, input: checkoutInputSchema.parse(body), ip: `198.51.100.${seq % 250}` }, deps)

const allocate = (storeId: string, orgId: string, now?: Date) =>
  getDb().transaction(tx => allocateOrderNumber(tx, { orgId, storeId, now }))

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('num')
  await openStore(tenant.store.id)
  menu = await seedMenu(tenant.store)
})

afterAll(async () => {
  await closeDb()
})

describe('allocateOrderNumber', () => {
  it('numbers orders 1, 2, 3 within the Vietnam day and formats YYMMDD-NNNN', async () => {
    const now = new Date('2026-12-14T03:00:00Z')
    const a = await allocate(tenant.store.id, tenant.org.id, now)
    const b = await allocate(tenant.store.id, tenant.org.id, now)
    expect(a).toEqual({ orderDate: '2026-12-14', dailyNumber: 1, orderNumber: '261214-0001' })
    expect(b).toEqual({ orderDate: '2026-12-14', dailyNumber: 2, orderNumber: '261214-0002' })
  })

  it('rolls over at midnight Vietnam time, not UTC', async () => {
    const before = await allocate(tenant.store.id, tenant.org.id, new Date('2026-12-14T23:59:59+07:00'))
    const after = await allocate(tenant.store.id, tenant.org.id, new Date('2026-12-15T00:00:00+07:00'))
    expect(before.orderNumber).toBe('261214-0001')
    expect(after.orderNumber).toBe('261215-0001')
    // 17:00 UTC ngày 14 đã là 00:00 ngày 15 ở Việt Nam.
    expect((await allocate(tenant.store.id, tenant.org.id, new Date('2026-12-14T17:00:00Z'))).orderNumber).toBe('261215-0002')
  })

  it('keeps a separate sequence per store', async () => {
    const other = await createStore(tenant.org.id, 'num-b')
    const now = new Date('2026-12-14T03:00:00Z')
    await allocate(tenant.store.id, tenant.org.id, now)
    await allocate(tenant.store.id, tenant.org.id, now)
    expect((await allocate(other.id, tenant.org.id, now)).dailyNumber).toBe(1)
  })

  it('has no cap: the 10000th order of the day gets 10000', async () => {
    await getDb().insert(storeDailyCounters).values({ orgId: tenant.org.id, storeId: tenant.store.id, orderDate: '2026-12-14', lastNumber: 9999 })
    const n = await allocate(tenant.store.id, tenant.org.id, new Date('2026-12-14T03:00:00Z'))
    expect(n).toEqual({ orderDate: '2026-12-14', dailyNumber: 10000, orderNumber: '261214-10000' })
  })

  it('returns the number when the transaction rolls back, leaving no gap', async () => {
    const now = new Date('2026-12-14T03:00:00Z')
    await expect(getDb().transaction(async (tx) => {
      await allocateOrderNumber(tx, { orgId: tenant.org.id, storeId: tenant.store.id, now })
      throw new Error('rollback')
    })).rejects.toThrow('rollback')
    expect((await allocate(tenant.store.id, tenant.org.id, now)).dailyNumber).toBe(1)
  })

  it('uses the database clock by default, matching the Vietnam date of now', async () => {
    const n = await allocate(tenant.store.id, tenant.org.id)
    expect(n.orderDate).toBe(toVnDate(new Date()))
  })
})

describe('createOrder — order numbers', () => {
  it('stores and returns the order number, and the date matches created_at in Vietnam time', async () => {
    const first = await place(nextBody(menu))
    const second = await place(nextBody(menu))
    expect(first.response.dailyNumber).toBe(1)
    expect(second.response.dailyNumber).toBe(2)
    expect(second.response.orderNumber).toMatch(/^\d{6}-0002$/)

    const [row] = await getDb().select().from(orders).where(eq(orders.publicCode, first.response.publicCode))
    expect(row).toMatchObject({ dailyNumber: 1, orderNumber: first.response.orderNumber })
    expect(row!.orderDate).toBe(toVnDate(row!.createdAt))
    expect(first.response.orderNumber.slice(0, 6)).toBe(row!.orderDate.slice(2).replaceAll('-', ''))
  })

  it('gives 20 concurrent orders 20 distinct consecutive numbers', async () => {
    const bodies = Array.from({ length: 20 }, () => nextBody(menu))
    const results = await Promise.all(bodies.map((body, i) =>
      createOrder(getDb(), { slug: tenant.store.slug, input: checkoutInputSchema.parse(body), ip: `203.0.113.${i + 1}` })))
    const numbers = results.map(r => r.response.dailyNumber).sort((a, b) => a - b)
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })

  it('does not allocate a new number when an idempotent request is replayed', async () => {
    const body = nextBody(menu)
    const first = await place(body)
    const retry = await place(body)
    expect(retry.replayed).toBe(true)
    expect(retry.response.orderNumber).toBe(first.response.orderNumber)
    expect(retry.response.dailyNumber).toBe(first.response.dailyNumber)
    expect((await place(nextBody(menu))).response.dailyNumber).toBe(first.response.dailyNumber + 1)
  })

  it('does not consume a number when order creation fails after allocating', async () => {
    const boom = async () => { throw new Error('boom') }
    await expect(place(nextBody(menu), tenant.store.slug, { beforeCommit: boom })).rejects.toThrow('boom')
    expect((await place(nextBody(menu))).response.dailyNumber).toBe(1)
  })

  it('allocates once even when the public code has to be retried', async () => {
    const codes = ['DUPE22', 'DUPE22', 'FRESH3']
    const deps = { generatePublicCode: () => codes.shift() ?? 'LAST44' }
    const first = await place(nextBody(menu), tenant.store.slug, { generatePublicCode: () => 'DUPE22' })
    const second = await place(nextBody(menu), tenant.store.slug, deps)
    expect(first.response.dailyNumber).toBe(1)
    expect(second.response.publicCode).toBe('FRESH3')
    expect(second.response.dailyNumber).toBe(2)
    const [counter] = await getDb().select().from(storeDailyCounters)
      .where(and(eq(storeDailyCounters.storeId, tenant.store.id)))
    expect(counter!.lastNumber).toBe(2)
  })

  it('numbers each store independently', async () => {
    const other = await createStore(tenant.org.id, 'num-c')
    await openStore(other.id)
    const otherMenu = await seedMenu({ id: other.id, orgId: tenant.org.id })
    await place(nextBody(menu))
    await place(nextBody(menu))
    expect((await place(nextBody(otherMenu), other.slug)).response.dailyNumber).toBe(1)
  })
})

describe('E4 — order numbers with a store code', () => {
  const setCode = (storeId: string, code: string | null) => getDb().update(stores).set({ code }).where(eq(stores.id, storeId))

  it('puts the store code in front of the number', async () => {
    await setCode(tenant.store.id, 'Q7')
    const now = new Date('2026-12-16T03:00:00Z')
    expect(await allocate(tenant.store.id, tenant.org.id, now)).toEqual({ orderDate: '2026-12-16', dailyNumber: 1, orderNumber: 'Q7-261216-0001' })
  })

  it('keeps counting the same day after the code is entered; earlier numbers do not change', async () => {
    const first = await place(nextBody(menu))
    await setCode(tenant.store.id, 'Q7')
    const second = await place(nextBody(menu))
    const date = first.response.orderNumber.slice(0, 6)
    expect(first.response.orderNumber).toBe(`${date}-0001`)
    expect(second.response.orderNumber).toBe(`Q7-${date}-0002`)
    const rows = await getDb().select({ orderNumber: orders.orderNumber }).from(orders).where(eq(orders.storeId, tenant.store.id)).orderBy(orders.dailyNumber)
    expect(rows.map(row => row.orderNumber)).toEqual([`${date}-0001`, `Q7-${date}-0002`])
  })

  it('refuses to allocate for a store that is not in the given organization', async () => {
    const other = await createTenant('num-x')
    await expect(allocate(tenant.store.id, other.org.id)).rejects.toThrow(/store not found/)
  })
})

// Hàm tạo nhiều đơn một lần trong test phải đánh số y như tạo từng đơn, nếu không các test dùng nó kiểm tra sai thứ.
describe('test fixture insertRawOrders', () => {
  it('takes consecutive numbers from the store counter, in list order, like insertRawOrder one by one', async () => {
    await getDb().update(stores).set({ code: 'Q7' }).where(eq(stores.id, tenant.store.id))
    const first = await insertRawOrder(tenant.store)
    const batch = await insertRawOrders(tenant.store, [{ customerName: 'A' }, { customerName: 'B' }, { customerName: 'C' }])
    const after = await insertRawOrder(tenant.store)
    const date = first.orderNumber.slice(3, 9)
    expect(batch.map(row => row.customerName)).toEqual(['A', 'B', 'C'])
    expect([first, ...batch, after].map(row => row.orderNumber)).toEqual([1, 2, 3, 4, 5].map(n => `Q7-${date}-000${n}`))
    expect(batch.every(row => row.orderDate === first.orderDate)).toBe(true)
    const [counter] = await getDb().select({ lastNumber: storeDailyCounters.lastNumber }).from(storeDailyCounters)
      .where(and(eq(storeDailyCounters.storeId, tenant.store.id), eq(storeDailyCounters.orderDate, first.orderDate)))
    expect(counter?.lastNumber).toBe(5)
    expect(await insertRawOrders(tenant.store, [])).toEqual([])
  })
})
