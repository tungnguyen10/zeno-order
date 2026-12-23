import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { checkoutInputSchema, type CheckoutBody } from '#shared/schemas/checkout'
import { closeDb, getDb } from '../../server/db/client'
import { customers, orders } from '../../server/db/schema'
import { upsertCustomerForOrder } from '../../server/services/customers/upsert-customer'
import { createOrder } from '../../server/services/ordering/create-order'
import { dineInBody, openStore, pickupBody, seedMenu, type SeededMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'

let tenant: Awaited<ReturnType<typeof createTenant>>
let menu: SeededMenu
let ip = 0

const place = (body: CheckoutBody, t = tenant) =>
  createOrder(getDb(), { slug: t.store.slug, input: checkoutInputSchema.parse(body), ip: `198.51.100.${++ip}` })
const orderRow = async (publicCode: string) =>
  (await getDb().select().from(orders).where(eq(orders.publicCode, publicCode)))[0]!
const complete = (publicCode: string) =>
  getDb().update(orders).set({ status: 'COMPLETED' }).where(eq(orders.publicCode, publicCode))

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('cus')
  await openStore(tenant.store.id)
  menu = await seedMenu(tenant.store)
})

afterAll(async () => {
  await closeDb()
})

describe('createOrder — customers', () => {
  it('links repeat orders with the same phone, written as 0… or +84…, to one customer', async () => {
    const a = await place(pickupBody(menu, { customer: { name: 'Lan', phone: '0912345678' } }))
    await complete(a.response.publicCode)
    const b = await place(pickupBody(menu, { customer: { name: 'Lan', phone: '+84 912 345 678' } }))

    const rows = await getDb().select().from(customers)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ orgId: tenant.org.id, phone: '0912345678', name: 'Lan' })
    expect((await orderRow(a.response.publicCode)).customerId).toBe(rows[0]!.id)
    expect((await orderRow(b.response.publicCode)).customerId).toBe(rows[0]!.id)
  })

  it('keeps first_order_at, updates the name, and never blanks it', async () => {
    const a = await place(pickupBody(menu, { customer: { name: 'Lan', phone: '0912345678' } }))
    const [before] = await getDb().select().from(customers)
    await complete(a.response.publicCode)
    const b = await place(pickupBody(menu, { customer: { name: 'Chị Lan', phone: '0912345678' } }))
    expect((await getDb().select().from(customers))[0]).toMatchObject({ name: 'Chị Lan', firstOrderAt: before!.firstOrderAt })
    await complete(b.response.publicCode)
    // Checkout đơn mang đi luôn có tên, nên trường hợp thiếu tên (ví dụ giao hàng chỉ có SĐT) đi thẳng vào upsert.
    for (const name of [null, '   ']) {
      await getDb().transaction(tx => upsertCustomerForOrder(tx, { orgId: tenant.org.id, phone: '0912345678', name }))
    }
    expect((await getDb().select().from(customers))[0]!.name).toBe('Chị Lan')
  })

  it('stores the folded name used for search', async () => {
    const { response } = await place(pickupBody(menu, { customer: { name: '  Nguyễn  Văn HÙNG ', phone: '0912345678' } }))
    expect((await orderRow(response.publicCode)).customerNameSearch).toBe('nguyen van hung')
  })

  it('leaves customer_id null for an order without a phone', async () => {
    const { response } = await place(dineInBody(menu))
    const row = await orderRow(response.publicCode)
    expect(row.customerId).toBeNull()
    expect(row.customerNameSearch).toBeNull()
    expect(await getDb().select().from(customers)).toHaveLength(0)
  })

  it('creates a separate customer per organization for the same phone', async () => {
    const other = await createTenant('cus-b')
    await openStore(other.store.id)
    const otherMenu = await seedMenu(other.store)
    await place(pickupBody(menu, { customer: { name: 'Lan', phone: '0912345678' } }))
    await place(pickupBody(otherMenu, { customer: { name: 'Lan', phone: '0912345678' } }), other)

    const rows = await getDb().select().from(customers)
    expect(rows.map(r => r.orgId).sort()).toEqual([tenant.org.id, other.org.id].sort())
  })

  it('does not touch the customer when an idempotent request is replayed', async () => {
    const body = pickupBody(menu, { customer: { name: 'Lan', phone: '0912345678' } })
    await place(body)
    const [before] = await getDb().select().from(customers)
    await place(body)
    const [after] = await getDb().select().from(customers)
    expect(after!.updatedAt).toEqual(before!.updatedAt)
  })
})

describe('upsertCustomerForOrder', () => {
  it('returns null without a phone', async () => {
    const id = await getDb().transaction(tx => upsertCustomerForOrder(tx, { orgId: tenant.org.id, phone: null, name: 'Lan' }))
    expect(id).toBeNull()
  })

  it('yields one customer for 10 concurrent upserts of the same phone', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      getDb().transaction(tx => upsertCustomerForOrder(tx, { orgId: tenant.org.id, phone: '0987654321', name: `Khách ${i}` }))))
    expect(new Set(ids).size).toBe(1)
    expect(await getDb().select().from(customers)).toHaveLength(1)
  })

  it('rejects a phone that is not normalized', async () => {
    await expect(getDb().transaction(tx => upsertCustomerForOrder(tx, { orgId: tenant.org.id, phone: '+84912345678', name: null })))
      .rejects.toThrow()
  })
})
