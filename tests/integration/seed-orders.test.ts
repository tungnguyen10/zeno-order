import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { and, asc, count, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { customerNameSearch } from '#shared/order-number'
import { addDays, toVnDate } from '#shared/vn-date'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { categories, customers, orderCupProgress, orderEvents, orderPayments, orders, storeDailyCounters } from '../../server/db/schema'
import { searchStoreOrders } from '../../server/services/ordering/board'
import { SAMPLE_ORDERS, seedOrderKey, seedSampleOrders } from '../../server/services/ordering/seed-orders'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant

const ctxOf = (t: Tenant = tenant): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'OWNER', userId: t.owner.userId })
const search = async (q: string) => (await searchStoreOrders(getDb(), ctxOf(), q)).orders
const storeOrders = (storeId = tenant.store.id) => getDb().select().from(orders).where(eq(orders.storeId, storeId)).orderBy(asc(orders.createdAt))
const countOf = async (table: typeof orders | typeof customers | typeof storeDailyCounters | typeof categories, orgId = tenant.org.id) =>
  (await getDb().select({ n: count() }).from(table).where(eq(table.orgId, orgId)))[0]!.n

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('seedo')
})

afterAll(async () => {
  await closeDb()
})

// One seed run is ~100 statements in one transaction: ~30 s from a CI runner to Neon, and some tests seed
// two or three times.
describe('G — sample orders', { timeout: 180_000 }, () => {
  it('writes the whole set once: every status, three days, normalised names and phones, a menu if missing', async () => {
    await expect(seedSampleOrders(getDb(), tenant.store.id)).resolves.toEqual({ created: true, orders: SAMPLE_ORDERS.length })
    const rows = await storeOrders()
    expect(rows).toHaveLength(15)
    expect(await countOf(categories)).toBe(1)

    // Every status the board knows (AWAITING_PAYMENT needs a bank receiver; not part of the sample).
    const byStatus = Object.groupBy(rows, row => row.status)
    expect(Object.fromEntries(Object.entries(byStatus).map(([status, list]) => [status, list!.length]))).toEqual({
      NEW: 2, PREPARING: 2, READY: 1, DELIVERING: 1, COMPLETED: 7, CANCELLED: 2,
    })
    expect(new Set(rows.map(row => row.fulfillmentType))).toEqual(new Set(['DINE_IN', 'PICKUP', 'DELIVERY']))
    const today = toVnDate(new Date())
    expect(new Set(rows.map(row => row.orderDate))).toEqual(new Set([addDays(today, -2), addDays(today, -1), today]))
    expect(rows.every(row => row.createdAt.getTime() <= Date.now())).toBe(true)

    // Search strings come from the app's own normaliser, NFD input included.
    for (const row of rows) expect(row.customerNameSearch).toBe(customerNameSearch(row.customerName))
    expect(rows.find(row => row.customerName?.startsWith('Ph'))!.customerName).toBe('Phạm   Thu')
    expect(rows.filter(row => row.customerNameSearch === 'tran thi dao')).toHaveLength(2)
    expect(rows.filter(row => row.customerName === null).map(row => row.fulfillmentType)).toEqual(['DINE_IN', 'DINE_IN'])
    expect(rows.every(row => row.customerPhone === null || /^090000\d{4}$/.test(row.customerPhone))).toBe(true)

    // Three ways of typing one phone → one customer; the latest name wins.
    const hung = await getDb().select().from(customers).where(and(eq(customers.orgId, tenant.org.id), eq(customers.phone, '0900001234')))
    expect(hung).toHaveLength(1)
    expect(rows.filter(row => row.customerId === hung[0]!.id)).toHaveLength(3)
    expect(hung[0]!.firstOrderAt.getTime()).toBe(rows[0]!.createdAt.getTime())
    const [yen] = await getDb().select().from(customers).where(and(eq(customers.orgId, tenant.org.id), eq(customers.phone, '0900005678')))
    expect(yen!.name).toBe('Yến Võ')
    expect(await countOf(customers)).toBe(6)

    // Completed orders are paid in cash; each completed or cancelled order has its history.
    const payments = await getDb().select().from(orderPayments).where(eq(orderPayments.storeId, tenant.store.id))
    expect(payments).toHaveLength(7)
    expect(rows.filter(row => row.status === 'COMPLETED').every(row => row.paymentStatus === 'PAID')).toBe(true)
    const events = await getDb().select().from(orderEvents).where(eq(orderEvents.storeId, tenant.store.id))
    expect(events.filter(event => event.eventType === 'CREATED')).toHaveLength(15)
    const cancels = events.filter(event => event.eventType === 'CANCELLED').map(event => event.metadata)
    expect(cancels).toEqual(expect.arrayContaining([expect.objectContaining({ by: 'GUEST', intent: 'EDIT' }), expect.objectContaining({ reason: 'Hết nguyên liệu' })]))
    expect(events.filter(event => event.eventType !== 'CREATED' && event.actorUserId === tenant.owner.userId).length).toBeGreaterThan(0)
  })

  it('makes the sample findable by name, phone suffix and call number, with ticked cups on the board', async () => {
    await seedSampleOrders(getDb(), tenant.store.id)
    const names = async (q: string) => (await search(q)).map(order => order.customerName)

    expect(await names('van hung')).toEqual(['Nguyễn Văn Hùng', 'Nguyễn Văn Hùng', 'Nguyễn Văn Hùng'])
    expect(await names('dao')).toHaveLength(2)
    expect(await names('le minh')).toEqual(['LÊ MINH ANH', 'LÊ MINH ANH'])
    expect(await names('pham thu')).toHaveLength(2)
    expect(await names('1234')).toEqual(['Nguyễn Văn Hùng', 'Nguyễn Văn Hùng', 'Nguyễn Văn Hùng'])

    // `0001` exists on each of the three days; today's comes first.
    const ones = await search('0001')
    const today = toVnDate(new Date())
    expect(ones.map(order => order.dailyNumber)).toEqual([1, 1, 1])
    expect(ones[0]!.orderNumber.startsWith(today.slice(2).replaceAll('-', ''))).toBe(true)

    const ticked = (await search('tran thi dao')).find(order => order.status === 'PREPARING')!
    expect([ticked.cupsDone, ticked.cupsTotal]).toEqual([2, 3])
    expect(ticked.items.flatMap(item => item.cups).filter(cup => cup.done).map(cup => cup.cupNo)).toEqual([1, 3])
    const edited = (await search('pham thu')).find(order => order.status === 'CANCELLED')!
    expect(edited.cancelledBy).toBe('GUEST_EDIT')
  })

  it('carries the store code in every number', async () => {
    const coded = await createTenant('seedc', { code: 'SD' })
    await seedSampleOrders(getDb(), coded.store.id)
    const rows = await storeOrders(coded.store.id)
    expect(rows.every(row => /^SD-\d{6}-\d{4}$/.test(row.orderNumber))).toBe(true)
  })

  it('does nothing the second time, run one after the other or both at once, and leaves other stores alone', async () => {
    const other = await createTenant('seedx')
    await seedSampleOrders(getDb(), tenant.store.id)
    await expect(seedSampleOrders(getDb(), tenant.store.id)).resolves.toEqual({ created: false, orders: 0 })
    expect(await storeOrders()).toHaveLength(15)

    const [a, b] = await Promise.all([seedSampleOrders(getDb(), other.store.id), seedSampleOrders(getDb(), other.store.id)])
    expect([a.created, b.created].sort()).toEqual([false, true])
    expect(await storeOrders(other.store.id)).toHaveLength(15)
    expect(await storeOrders()).toHaveLength(15)
    const keys = (await storeOrders()).map(row => row.idempotencyKey).sort()
    expect(keys).toEqual(SAMPLE_ORDERS.map((_, index) => seedOrderKey(index + 1)).sort())
  })

  it('leaves nothing behind when it fails half-way: no orders, customers, counters, cups or menu', async () => {
    const failing = seedSampleOrders(getDb(), tenant.store.id, {}, { beforeCommit: async () => { throw new Error('boom') } })
    await expect(failing).rejects.toThrow('boom')
    for (const table of [orders, customers, storeDailyCounters, categories] as const) expect(await countOf(table)).toBe(0)
    expect(await getDb().select().from(orderCupProgress).where(eq(orderCupProgress.storeId, tenant.store.id))).toEqual([])
    // A later run still starts at 0001.
    await seedSampleOrders(getDb(), tenant.store.id)
    expect((await storeOrders())[0]!.dailyNumber).toBe(1)
  })

  it('rejects an unknown store without writing anything', async () => {
    await expect(seedSampleOrders(getDb(), '00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await getDb().select({ n: count() }).from(orders)).toEqual([{ n: 0 }])
  })
})

describe('G4 — npm run db:seed:orders safety guard', () => {
  const run = promisify(execFile)
  const script = (env: Record<string, string>) => run('npx', ['tsx', '--tsconfig', '.nuxt/tsconfig.server.json', 'scripts/seed-orders.ts'], {
    // A missing env file keeps .env.test from overriding the guard variables under test.
    env: { ...process.env, ENV_FILE: 'does-not-exist.env', ZENO_SEED_CATALOG: '', NEON_BRANCH: '', SEED_STORE_ID: '', ...env },
  })

  it.each([
    ['without the opt-in flag', { NEON_BRANCH: 'test' }],
    ['on production', { ZENO_SEED_CATALOG: '1', NEON_BRANCH: 'production' }],
  ])('refuses %s and writes nothing', async (_label, env) => {
    await expect(script({ ...env, SEED_STORE_ID: tenant.store.id })).rejects.toMatchObject({ code: 1 })
    expect(await storeOrders()).toEqual([])
  }, 60_000)
})
