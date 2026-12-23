import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { customerNameSearch } from '#shared/order-number'
import { checkoutInputSchema, type CheckoutBody } from '#shared/schemas/checkout'
import { toVnDate } from '#shared/vn-date'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orders } from '../../server/db/schema'
import { getOrderDetail, listBoard, searchStoreOrders } from '../../server/services/ordering/board'
import { cancelOrder } from '../../server/services/ordering/cancel-order'
import { createOrder } from '../../server/services/ordering/create-order'
import { cancelOrderByGuest } from '../../server/services/ordering/guest-cancel'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { openStore, pickupBody, seedMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { createStore, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant

const ctxOf = (t: Tenant = tenant, storeId = t.store.id): StoreContext => ({ orgId: t.org.id, storeId, role: 'OWNER', userId: t.owner.userId })
const search = async (q: string, ctx = ctxOf()) => (await searchStoreOrders(getDb(), ctx, q)).orders
const today = () => toVnDate(new Date())
const yymmdd = (date: string) => date.slice(2).replaceAll('-', '')

/** Đơn thô với số đơn và tên tìm kiếm tự đặt (bỏ qua bộ đếm). */
function rawOrder(over: { date?: string, n: number, name?: string | null, phone?: string | null } & Parameters<typeof createOrderRow>[1]) {
  const { date = today(), n, name = 'Lan', phone = '0912345678', ...rest } = over
  return createOrderRow(tenant.store, {
    orderDate: date,
    dailyNumber: n,
    orderNumber: `${yymmdd(date)}-${String(n).padStart(4, '0')}`,
    customerName: name,
    customerNameSearch: customerNameSearch(name),
    customerPhone: phone,
    ...rest,
  })
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('srch')
})

afterAll(async () => {
  await closeDb()
})

describe('A6 — order history search', () => {
  it('finds an order by its full number, with a dash, a space or nothing in between', async () => {
    const order = await rawOrder({ date: '2026-12-01', n: 42 })
    await rawOrder({ date: '2026-12-01', n: 43 })
    for (const q of ['261201-0042', '261201 0042', '2612010042']) {
      expect((await search(q)).map(o => o.id)).toEqual([order.id])
    }
  })

  it('treats 4 digits as a call number (today first, then newest day) and also as a phone suffix', async () => {
    const old = await rawOrder({ date: '2026-11-20', n: 42, phone: '0911111111' })
    const recent = await rawOrder({ date: '2026-12-01', n: 42, phone: '0922222222' })
    const todays = await rawOrder({ n: 42, phone: '0933333333' })
    const byPhone = await rawOrder({ n: 7, phone: '0944440042' })
    await rawOrder({ n: 8, phone: '0955555555' })

    expect((await search('0042')).map(o => o.id)).toEqual([todays.id, recent.id, old.id, byPhone.id])
  })

  it('finds by full phone in any written form and by 5–9 trailing digits, newest first', async () => {
    const first = await rawOrder({ n: 1, phone: '0912345678', status: 'COMPLETED' })
    const second = await rawOrder({ n: 2, phone: '0912345678' })
    await rawOrder({ n: 3, phone: '0987654321' })
    expect((await search('+84 912 345 678')).map(o => o.id)).toEqual([second.id, first.id])
    expect((await search('45678')).map(o => o.id)).toEqual([second.id, first.id])
  })

  it('matches names regardless of accents, case and word position', async () => {
    const hung = await rawOrder({ n: 1, name: 'Nguyễn Văn Hùng' })
    await rawOrder({ n: 2, name: 'Trần Thị Hương' })
    for (const q of ['hung', 'Hùng', 'van hung', 'HÙNG nguyen']) {
      expect((await search(q)).map(o => o.id), q).toEqual([hung.id])
    }
  })

  it('treats LIKE wildcards in the query literally', async () => {
    await rawOrder({ n: 1, name: 'Nguyễn Văn Hùng' })
    const literal = await rawOrder({ n: 2, name: 'Khách 50%_off' })
    expect(await search('%')).toEqual([])
    expect(await search('__')).toEqual([])
    expect((await search('50%_')).map(o => o.id)).toEqual([literal.id])
  })

  it('returns nothing for queries too short or not searchable', async () => {
    await rawOrder({ n: 1 })
    for (const q of ['', '  ', 'a', '12', '123456789012345']) expect(await search(q), q).toEqual([])
  })

  it('never returns another store\'s orders, even with the same order number', async () => {
    const mine = await rawOrder({ date: '2026-12-01', n: 1 })
    const other = await createStore(tenant.org.id, 'srch-b')
    await createOrderRow({ id: other.id, orgId: tenant.org.id }, { orderDate: '2026-12-01', dailyNumber: 1, orderNumber: '261201-0001' })
    expect((await search('261201-0001')).map(o => o.id)).toEqual([mine.id])
    expect((await search('Lan')).map(o => o.id)).toEqual([mine.id])
  })

  it('E5 — finds a coded order by its full number in any case, and by date + number without the code', async () => {
    const coded = await rawOrder({ date: '2026-12-16', n: 42, orderNumber: 'Q7-261216-0042' })
    const older = await rawOrder({ date: '2026-12-15', n: 42 })
    await rawOrder({ date: '2026-12-16', n: 43, orderNumber: 'Q7-261216-0043' })
    for (const q of ['Q7-261216-0042', 'q7 261216 0042', 'q7-2612160042', '261216-0042', '2612160042']) {
      expect((await search(q)).map(o => o.id), q).toEqual([coded.id])
    }
    expect((await search('261215-0042')).map(o => o.id)).toEqual([older.id])
  })

  it('E5 — a code that is not this store\'s finds nothing, even when the date and number match', async () => {
    await rawOrder({ date: '2026-12-16', n: 42, orderNumber: 'Q7-261216-0042' })
    await rawOrder({ date: '2026-12-15', n: 1 })
    expect(await search('HN01-261216-0042')).toEqual([])
    expect(await search('Q7-261215-0001')).toEqual([])
  })

  it('E5 — an impossible date finds nothing instead of failing', async () => {
    await rawOrder({ date: '2026-12-16', n: 42 })
    expect(await search('261340-0042')).toEqual([])
  })

  it('caps results at 30 and includes items, the order number and who cancelled', async () => {
    for (let n = 1; n <= 31; n++) await rawOrder({ n })
    const results = await search('Lan')
    expect(results).toHaveLength(30)
    expect(results[0]).toMatchObject({ dailyNumber: 31, items: [], cancelledBy: null })
  })
})

describe('A11/A12 — who cancelled', () => {
  async function guestOrder() {
    const token = generateToken()
    const order = await createOrderRow(tenant.store, { guestTokenHash: hashToken(token) })
    return { order, token }
  }
  const cancelledByOf = async (orderId: string) => (await getOrderDetail(getDb(), ctxOf(), orderId)).order.cancelledBy

  it('labels a guest cancel and a guest edit from the intent, and stores the intent on the event', async () => {
    const cancel = await guestOrder()
    const edit = await guestOrder()
    await cancelOrderByGuest(getDb(), cancel.token, { expectedStatus: 'NEW', intent: 'CANCEL' })
    await cancelOrderByGuest(getDb(), edit.token, { expectedStatus: 'NEW', intent: 'EDIT' })

    expect(await cancelledByOf(cancel.order.id)).toBe('GUEST_CANCEL')
    expect(await cancelledByOf(edit.order.id)).toBe('GUEST_EDIT')
    const [event] = await getDb().select().from(orderEvents).where(eq(orderEvents.orderId, edit.order.id))
    expect(event!.metadata).toMatchObject({ by: 'GUEST', intent: 'EDIT' })
  })

  it('treats a guest cancel without intent (older clients) as a plain cancel', async () => {
    const { order, token } = await guestOrder()
    await cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' })
    expect(await cancelledByOf(order.id)).toBe('GUEST_CANCEL')
  })

  it('labels staff and system cancellations, and leaves open orders unlabelled', async () => {
    const staff = await createOrderRow(tenant.store)
    await cancelOrder(getDb(), ctxOf(), { orderId: staff.id, expectedStatus: 'NEW', reason: 'Hết nguyên liệu' })
    const system = await createOrderRow(tenant.store, { status: 'CANCELLED', paymentMethod: 'BANK_QR' })
    await getDb().insert(orderEvents).values({
      orgId: tenant.org.id, storeId: tenant.store.id, orderId: system.id, actorUserId: null,
      eventType: 'AUTO_CANCELLED_UNPAID', fromState: 'AWAITING_PAYMENT', toState: 'CANCELLED', metadata: { reason: 'PAYMENT_TIMEOUT' },
    })
    const open = await createOrderRow(tenant.store)

    expect(await cancelledByOf(staff.id)).toBe('STAFF')
    expect(await cancelledByOf(system.id)).toBe('SYSTEM')
    expect(await cancelledByOf(open.id)).toBeNull()
  })

  it('shows who cancelled on the "Khác" tab', async () => {
    const { order, token } = await guestOrder()
    await cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW', intent: 'EDIT' })
    const board = await listBoard(getDb(), ctxOf(), { tab: 'other' })
    expect(board.orders.find(o => o.id === order.id)?.cancelledBy).toBe('GUEST_EDIT')
  })
})

describe('A7 — customer card in order details', () => {
  let ip = 0
  const place = async (body: CheckoutBody) =>
    (await createOrder(getDb(), { slug: tenant.store.slug, input: checkoutInputSchema.parse(body), ip: `198.51.100.${++ip}` })).response
  const setState = (publicCode: string, status: 'COMPLETED' | 'CANCELLED', paymentStatus: 'PAID' | 'UNPAID') =>
    getDb().update(orders).set({ status, paymentStatus }).where(eq(orders.publicCode, publicCode))
  const idOf = async (publicCode: string) => (await getDb().select().from(orders).where(eq(orders.publicCode, publicCode)))[0]!.id

  it('counts only this store\'s orders: non-cancelled, completed, and completed + paid spend', async () => {
    await openStore(tenant.store.id)
    const menu = await seedMenu(tenant.store)
    const body = () => pickupBody(menu, { customer: { name: 'Lan', phone: '0912345678' } })
    const paid = await place(body())
    await setState(paid.publicCode, 'COMPLETED', 'PAID')
    const unpaid = await place(body())
    await setState(unpaid.publicCode, 'COMPLETED', 'UNPAID')
    const cancelled = await place(body())
    await setState(cancelled.publicCode, 'CANCELLED', 'UNPAID')
    const current = await place(body())

    // Cùng tổ chức, cửa hàng khác: không được tính.
    const other = await createStore(tenant.org.id, 'srch-c')
    await openStore(other.id)
    const otherMenu = await seedMenu({ id: other.id, orgId: tenant.org.id })
    await createOrder(getDb(), { slug: other.slug, input: checkoutInputSchema.parse(pickupBody(otherMenu, { customer: { name: 'Lan', phone: '0912345678' } })), ip: '198.51.100.250' })

    const detail = await getOrderDetail(getDb(), ctxOf(), await idOf(current.publicCode))
    expect(detail.customer).toEqual({
      id: expect.any(String),
      name: 'Lan',
      phone: '0912345678',
      orderCount: 3,
      completedCount: 2,
      totalSpentVnd: paid.totalVnd,
      firstOrderAt: expect.any(String),
      lastOrderAt: expect.any(String),
    })
    expect(Date.parse(detail.customer!.firstOrderAt!)).toBeLessThanOrEqual(Date.parse(detail.customer!.lastOrderAt!))
  })

  it('2.3 — a guest "Sửa đơn" then re-order keeps one customer; the card counts only the live order', async () => {
    await openStore(tenant.store.id)
    const menu = await seedMenu(tenant.store)
    const body = () => pickupBody(menu, { customer: { name: 'Hùng', phone: '0912345678' } })
    const first = await place(body())
    await cancelOrderByGuest(getDb(), first.guestToken, { expectedStatus: 'NEW', intent: 'EDIT' })
    const second = await place(body())

    const [old, fresh] = await Promise.all([idOf(first.publicCode), idOf(second.publicCode)])
    const [oldRow] = await getDb().select().from(orders).where(eq(orders.id, old))
    const [freshRow] = await getDb().select().from(orders).where(eq(orders.id, fresh))
    expect(freshRow!.customerId).toBe(oldRow!.customerId)
    expect(oldRow!.status).toBe('CANCELLED')
    expect((await getOrderDetail(getDb(), ctxOf(), old)).order.cancelledBy).toBe('GUEST_EDIT')
    expect((await getOrderDetail(getDb(), ctxOf(), fresh)).customer).toMatchObject({ id: oldRow!.customerId, orderCount: 1, completedCount: 0 })
  })

  it('is null for an order without a phone', async () => {
    const order = await createOrderRow(tenant.store, { customerPhone: null })
    expect((await getOrderDetail(getDb(), ctxOf(), order.id)).customer).toBeNull()
  })
})
