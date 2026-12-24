import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { checkoutInputSchema, type CheckoutBody } from '#shared/schemas/checkout'
import { closeDb, getDb } from '../../server/db/client'
import { orders } from '../../server/db/schema'
import type { StoreContext } from '../../server/auth/guards'
import { cancelOrder } from '../../server/services/ordering/cancel-order'
import { changeOrderStatus } from '../../server/services/ordering/change-status'
import { createOrder } from '../../server/services/ordering/create-order'
import { setCupDone } from '../../server/services/ordering/cup-progress'
import { getPublicOrderView } from '../../server/services/ordering/public-view'
import { AppError } from '../../server/utils/errors'
import { deliveryBody, dineInBody, openStore, pickupBody, seedMenu, teaItem, type SeededMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { addStaff, addZoneWards, createTenant } from '../support/fixtures'
import { findForbiddenKeys } from '../support/json'

let tenant: Awaited<ReturnType<typeof createTenant>>
let menu: SeededMenu

const place = (body: CheckoutBody) =>
  createOrder(getDb(), { slug: tenant.store.slug, input: checkoutInputSchema.parse(body), ip: '203.0.113.7' })

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('a')
  await openStore(tenant.store.id, { deliveryEnabled: true })
  menu = await seedMenu(tenant.store)
})

afterAll(async () => {
  await closeDb()
})

describe('getPublicOrderView', () => {
  it('returns the customer-facing view of a delivery order without internal ids or PII', async () => {
    const { response } = await place(deliveryBody(menu))
    const view = await getPublicOrderView(getDb(), response.guestToken)

    expect(view).toEqual({
      publicCode: response.publicCode,
      orderNumber: response.orderNumber,
      dailyNumber: response.dailyNumber,
      status: 'NEW',
      paymentStatus: 'UNPAID',
      paymentMethod: 'PAY_ON_RECEIPT',
      fulfillmentType: 'DELIVERY',
      tableLabel: null,
      deliveryZoneName: 'Quận 1',
      deliveryWardName: null,
      customerName: 'Lan',
      phoneMasked: '*******678',
      items: [{
        name: 'Trà sữa trân châu',
        quantity: 2,
        unitPriceVnd: 35_000,
        lineTotalVnd: 70_000,
        options: [{ name: 'M', priceDeltaVnd: 0 }],
        note: null,
      }],
      subtotalVnd: 70_000,
      deliveryFeeVnd: 15_000,
      totalVnd: 85_000,
      createdAt: expect.any(String),
      store: { name: tenant.store.name, slug: tenant.store.slug },
      qr: null,
      canGuestCancel: true,
      timeline: [{ status: 'NEW', at: expect.any(String) }],
      cupsDone: 0,
      cupsTotal: 2,
      openRequests: [],
    })

    expect(findForbiddenKeys(view)).toEqual([])
    const raw = JSON.stringify(view)
    for (const secret of ['0912345678', '12 Lê Lợi', tenant.org.id, tenant.store.id]) expect(raw).not.toContain(secret)
  })

  it('shows the table label for dine-in and keeps item notes verbatim', async () => {
    const { response } = await place(dineInBody(menu, { items: [teaItem(menu, { note: '<b>ít đá</b>' })] }))
    const view = await getPublicOrderView(getDb(), response.guestToken)
    expect(view).toMatchObject({ fulfillmentType: 'DINE_IN', tableLabel: 'Bàn 05', deliveryZoneName: null, deliveryWardName: null, customerName: null, phoneMasked: null })
    expect(view.items[0]!.note).toBe('<b>ít đá</b>')
  })

  it('exposes the ward snapshot for ward-based delivery', async () => {
    await addZoneWards(tenant.store, menu.zone.id, [{ code: '26743', name: 'Phường Bến Thành' }])
    const { response } = await place(deliveryBody(menu, { deliveryWardCode: '26743' }))
    expect(await getPublicOrderView(getDb(), response.guestToken)).toMatchObject({ deliveryZoneName: 'Quận 1', deliveryWardName: 'Phường Bến Thành' })
  })

  it('follows status changes made by staff', async () => {
    const { response } = await place(pickupBody(menu))
    await getDb().update(orders).set({ status: 'PREPARING' }).where(eq(orders.publicCode, response.publicCode))
    expect((await getPublicOrderView(getDb(), response.guestToken)).status).toBe('PREPARING')
  })

  it('gives the time of each status reached and the cups done, for the guest timeline', async () => {
    const { response } = await place(pickupBody(menu, { items: [teaItem(menu, { quantity: 3 })], expectedTotalVnd: 105_000 }))
    const [row] = await getDb().select().from(orders).where(eq(orders.publicCode, response.publicCode))
    const staff: StoreContext = { orgId: tenant.org.id, storeId: tenant.store.id, role: 'STAFF', userId: (await addStaff(tenant.store)).userId }
    const viewOf = () => getPublicOrderView(getDb(), response.guestToken)

    await setCupDone(getDb(), staff, { orderId: row!.id, cupNo: 1, done: true })
    await setCupDone(getDb(), staff, { orderId: row!.id, cupNo: 3, done: true })
    const preparing = await viewOf()
    expect(preparing).toMatchObject({ status: 'PREPARING', cupsDone: 2, cupsTotal: 3 })
    expect(preparing.timeline.map(step => step.status)).toEqual(['NEW', 'PREPARING'])

    await changeOrderStatus(getDb(), staff, { orderId: row!.id, expectedStatus: 'PREPARING', nextStatus: 'READY' })
    const ready = await viewOf()
    expect(ready).toMatchObject({ status: 'READY', cupsDone: 3, cupsTotal: 3 })
    expect(ready.timeline.map(step => step.status)).toEqual(['NEW', 'PREPARING', 'READY'])
    const times = ready.timeline.map(step => Date.parse(step.at))
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(times.every(Number.isFinite)).toBe(true)
  })

  it('ends a cancelled order with the cancel time, without who cancelled or why', async () => {
    const { response } = await place(pickupBody(menu))
    const [row] = await getDb().select().from(orders).where(eq(orders.publicCode, response.publicCode))
    const staffId = (await addStaff(tenant.store)).userId
    await cancelOrder(getDb(), { orgId: tenant.org.id, storeId: tenant.store.id, role: 'STAFF', userId: staffId }, { orderId: row!.id, expectedStatus: 'NEW', reason: 'Hết nguyên liệu' })

    const view = await getPublicOrderView(getDb(), response.guestToken)
    expect(view.timeline.map(step => step.status)).toEqual(['NEW', 'CANCELLED'])
    expect(view.cupsDone).toBe(0)
    const raw = JSON.stringify(view)
    for (const secret of ['Hết nguyên liệu', staffId]) expect(raw).not.toContain(secret)
  })

  it('answers every kind of bad token with the same NOT_FOUND', async () => {
    const { response } = await place(pickupBody(menu))
    const [row] = await getDb().select().from(orders)
    const bad = ['', 'short', 'x'.repeat(43), 'a b c', '../../etc/passwd', response.guestToken.toUpperCase(), `${response.guestToken}x`, row!.guestTokenHash]
    for (const token of bad) {
      const error = await getPublicOrderView(getDb(), token).then(() => null, (e: unknown) => e)
      expect(error).toBeInstanceOf(AppError)
      expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng' })
    }
  })
})
