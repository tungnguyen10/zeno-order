import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { checkoutInputSchema, type CheckoutBody } from '#shared/schemas/checkout'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orderPayments, orders, products } from '../../server/db/schema'
import { setProductAvailability } from '../../server/services/catalog/products'
import { listBoard } from '../../server/services/ordering/board'
import { cancelOrder } from '../../server/services/ordering/cancel-order'
import { changeOrderStatus } from '../../server/services/ordering/change-status'
import { ACTIVE_ORDER_MAX_AGE_MS, MAX_OPEN_ORDERS_PER_PHONE, MAX_OPEN_ORDERS_PER_TABLE, MAX_PENDING_TRANSFERS } from '../../server/services/ordering/constants'
import { createOrder } from '../../server/services/ordering/create-order'
import { cancelOrderByGuest } from '../../server/services/ordering/guest-cancel'
import { getPublicOrderView } from '../../server/services/ordering/public-view'
import { collectTableBill } from '../../server/services/ordering/table-bill'
import { recordBankTransaction } from '../../server/services/payments/record-bank-transaction'
import { AppError } from '../../server/utils/errors'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { dineInBody, openStore, pickupBody, seedMenu, type SeededMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderItem, createOrderRow, createPaymentRow } from '../support/order-fixtures'
import { bankTxInput, createAwaitingOrder, createPaymentSetup } from '../support/webhook-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant

const ctxOf = (role: 'OWNER' | 'STAFF' = 'OWNER', userId = tenant.owner.userId): StoreContext => ({
  orgId: tenant.org.id, storeId: tenant.store.id, role, userId,
})
const rowOf = async (id: string) => (await getDb().select().from(orders).where(eq(orders.id, id)))[0]!
const eventsOf = (id: string) => getDb().select().from(orderEvents).where(eq(orderEvents.orderId, id))
const paymentsOf = (id: string) => getDb().select().from(orderPayments).where(eq(orderPayments.orderId, id))

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(AppError)
  return error as AppError
}

/** Raw order the guest can reach with a real token. */
async function guestOrder(over: Parameters<typeof createOrderRow>[1] = {}) {
  const token = generateToken()
  const order = await createOrderRow(tenant.store, { guestTokenHash: hashToken(token), ...over })
  return { order, token }
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('p1')
})

afterAll(async () => {
  await closeDb()
})

describe('A1 — staff toggles product availability', () => {
  it('lets staff mark a product sold out without touching other fields', async () => {
    const menu = await seedMenu(tenant.store)
    const staff = await addStaff(tenant.store)
    const result = await setProductAvailability(getDb(), ctxOf('STAFF', staff.userId), menu.tea.id, false)
    expect(result).toMatchObject({ id: menu.tea.id, isAvailable: false, name: menu.tea.name })
    const [row] = await getDb().select().from(products).where(eq(products.id, menu.tea.id))
    expect(row!.isAvailable).toBe(false)
  })

  it('treats a product of another store as not found and leaves it alone', async () => {
    const other = await createTenant('p1-other-menu')
    const foreign = await seedMenu(other.store)
    const error = await appError(setProductAvailability(getDb(), ctxOf(), foreign.tea.id, false))
    expect(error.code).toBe('NOT_FOUND')
    const [row] = await getDb().select().from(products).where(eq(products.id, foreign.tea.id))
    expect(row!.isAvailable).toBe(true)
  })
})

describe('A4 — complete and collect cash in one transaction', () => {
  it('completes an unpaid COD order and records the cash payment atomically', async () => {
    const order = await createOrderRow(tenant.store, { status: 'READY', totalVnd: 70_000 })
    const result = await changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'READY', nextStatus: 'COMPLETED', collectCash: true })
    expect(result).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID' })
    expect(await rowOf(order.id)).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID' })
    expect(await paymentsOf(order.id)).toEqual([expect.objectContaining({ method: 'CASH', amountVnd: 70_000 })])
    expect((await eventsOf(order.id)).map(event => event.eventType).sort()).toEqual(['PAYMENT_RECORDED', 'STATUS_CHANGED'])
  })

  it('refuses for a bank-transfer order and leaves it untouched', async () => {
    const order = await createOrderRow(tenant.store, { status: 'READY', paymentMethod: 'BANK_QR', paymentStatus: 'PAID' })
    await appError(changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'READY', nextStatus: 'COMPLETED', collectCash: true }))
    expect(await rowOf(order.id)).toMatchObject({ status: 'READY', paymentStatus: 'PAID' })
    expect(await eventsOf(order.id)).toHaveLength(0)
  })

  it('reports a conflict when someone already collected the cash, without completing', async () => {
    const order = await createOrderRow(tenant.store, { status: 'READY', paymentStatus: 'PAID' })
    const error = await appError(changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'READY', nextStatus: 'COMPLETED', collectCash: true }))
    expect(error.code).toBe('STATUS_CONFLICT')
    expect(await rowOf(order.id)).toMatchObject({ status: 'READY', paymentStatus: 'PAID' })
  })

  it('rolls the status change back when recording the cash fails part-way', async () => {
    const order = await createOrderRow(tenant.store, { status: 'READY', totalVnd: 40_000 })
    // A stray payment row makes the cash insert hit the unique index after the status update already ran.
    await createPaymentRow(order, { amountVnd: 40_000, recordedBy: tenant.owner.userId })
    const error = await appError(changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'READY', nextStatus: 'COMPLETED', collectCash: true }))
    expect(error.code).toBe('STATUS_CONFLICT')
    expect(await rowOf(order.id)).toMatchObject({ status: 'READY', paymentStatus: 'UNPAID' })
    expect(await eventsOf(order.id)).toHaveLength(0)
    expect(await paymentsOf(order.id)).toHaveLength(1)
  })

  it('lets only one of two simultaneous collect-and-complete taps win and records the cash once', async () => {
    const order = await createOrderRow(tenant.store, { status: 'READY', totalVnd: 55_000 })
    const staff = await addStaff(tenant.store)
    const tap = (ctx: StoreContext) => changeOrderStatus(getDb(), ctx, { orderId: order.id, expectedStatus: 'READY', nextStatus: 'COMPLETED', collectCash: true })
    const results = await Promise.allSettled([tap(ctxOf()), tap(ctxOf('STAFF', staff.userId))])

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    const lost = results.find(result => result.status === 'rejected') as PromiseRejectedResult
    expect(lost.reason).toMatchObject({ code: 'STATUS_CONFLICT' })
    expect(await rowOf(order.id)).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID' })
    expect(await paymentsOf(order.id)).toHaveLength(1)
    expect((await eventsOf(order.id)).map(event => event.eventType).sort()).toEqual(['PAYMENT_RECORDED', 'STATUS_CHANGED'])
  })

  it('rejects collectCash on a step that does not complete', async () => {
    const order = await createOrderRow(tenant.store, { status: 'NEW' })
    const error = await appError(changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'NEW', nextStatus: 'PREPARING', collectCash: true }))
    expect(error.code).toBe('VALIDATION_FAILED')
    expect(await rowOf(order.id)).toMatchObject({ status: 'NEW', paymentStatus: 'UNPAID' })
  })
})

describe('H1 — open-order caps per table and per phone', () => {
  let menu: SeededMenu
  const place = (body: CheckoutBody, ip = '203.0.113.7') =>
    createOrder(getDb(), { slug: tenant.store.slug, input: checkoutInputSchema.parse(body), ip })

  beforeEach(async () => {
    await openStore(tenant.store.id)
    menu = await seedMenu(tenant.store)
  })

  it(`allows ${MAX_OPEN_ORDERS_PER_PHONE} open orders per phone, then asks the guest to wait`, async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_PHONE; i++) await place(pickupBody(menu))
    const error = await appError(place(pickupBody(menu)))
    expect(error).toMatchObject({ code: 'RATE_LIMITED', details: { reason: 'OPEN_ORDERS_LIMIT', max: MAX_OPEN_ORDERS_PER_PHONE } })
    // Another phone on the same café Wi-Fi is not affected.
    await place(pickupBody(menu, { customer: { name: 'Minh', phone: '0987654321' } }))
  })

  it('frees a slot once an order is completed or cancelled', async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_PHONE; i++) await place(pickupBody(menu))
    const [first] = await getDb().select().from(orders).limit(1)
    await getDb().update(orders).set({ status: 'COMPLETED' }).where(eq(orders.id, first!.id))
    expect((await place(pickupBody(menu))).replayed).toBe(false)
  })

  it(`allows ${MAX_OPEN_ORDERS_PER_TABLE} open orders per table`, async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_TABLE; i++) await place(dineInBody(menu))
    const error = await appError(place(dineInBody(menu)))
    expect(error).toMatchObject({ code: 'RATE_LIMITED', details: { reason: 'OPEN_ORDERS_LIMIT', max: MAX_OPEN_ORDERS_PER_TABLE } })
  })

  it('a table collected with "Thu cả bàn" but never closed with "Hoàn tất" is free for the next guests right away', async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_TABLE; i++) await place(dineInBody(menu))
    const placed = await getDb().select().from(orders)
    await getDb().update(orders).set({ status: 'READY' })
    const bill = await collectTableBill(getDb(), ctxOf(), placed[0]!.id, { orderIds: placed.map(o => o.id), expectedTotalVnd: placed.reduce((sum, o) => sum + o.totalVnd, 0) })
    expect(bill.paidCount).toBe(MAX_OPEN_ORDERS_PER_TABLE)
    // Đã thu cả bàn, đơn vẫn READY vì chưa ai bấm "Hoàn tất": khách kế tiếp ngồi bàn đó gọi món được ngay.
    expect(await rowOf(placed[0]!.id)).toMatchObject({ status: 'READY', paymentStatus: 'PAID' })
    expect((await place(dineInBody(menu))).replayed).toBe(false)
  })

  it('still counts orders the kitchen is making even when they are already paid, and ready orders not yet paid', async () => {
    const seat = { fulfillmentType: 'DINE_IN' as const, tableId: menu.table.id, tableLabel: 'Bàn 05', customerPhone: null }
    await createOrderRow(tenant.store, { ...seat, status: 'PREPARING', paymentStatus: 'PAID' })
    await createOrderRow(tenant.store, { ...seat, status: 'READY', paymentStatus: 'UNPAID' })
    await createOrderRow(tenant.store, { ...seat, status: 'NEW' })
    await createOrderRow(tenant.store, { ...seat, status: 'READY', paymentStatus: 'PAID' })
    expect(await appError(place(dineInBody(menu)))).toMatchObject({ code: 'RATE_LIMITED', details: { reason: 'OPEN_ORDERS_LIMIT' } })
  })

  it('stops counting a table\'s unpaid forgotten orders after 12 hours', async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_TABLE; i++) await place(dineInBody(menu))
    await getDb().update(orders).set({ status: 'READY' })
    expect(await appError(place(dineInBody(menu)))).toMatchObject({ code: 'RATE_LIMITED', details: { reason: 'OPEN_ORDERS_LIMIT' } })
    // Sáng hôm sau (quá 12 giờ): khách mới ngồi bàn đó đặt được.
    await getDb().update(orders).set({ createdAt: new Date(Date.now() - ACTIVE_ORDER_MAX_AGE_MS - 60_000) })
    expect((await place(dineInBody(menu))).replayed).toBe(false)
  })

  it('stops counting a phone\'s forgotten ready orders after 12 hours', async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_PHONE; i++) await place(pickupBody(menu))
    await getDb().update(orders).set({ status: 'READY', createdAt: new Date(Date.now() - ACTIVE_ORDER_MAX_AGE_MS + 60_000) })
    expect(await appError(place(pickupBody(menu)))).toMatchObject({ code: 'RATE_LIMITED', details: { reason: 'OPEN_ORDERS_LIMIT' } })
    await getDb().update(orders).set({ createdAt: new Date(Date.now() - ACTIVE_ORDER_MAX_AGE_MS - 60_000) })
    expect((await place(pickupBody(menu))).replayed).toBe(false)
  })

  it('does not count unpaid transfer orders as open kitchen orders', async () => {
    for (let i = 0; i < MAX_OPEN_ORDERS_PER_PHONE; i++) {
      await createOrderRow(tenant.store, { status: 'AWAITING_PAYMENT', paymentMethod: 'BANK_QR', paymentStatus: 'PENDING' })
    }
    expect((await place(pickupBody(menu))).replayed).toBe(false)
  })

  it(`caps pending bank transfers at ${MAX_PENDING_TRANSFERS} per phone`, async () => {
    for (let i = 0; i < MAX_PENDING_TRANSFERS; i++) {
      await createOrderRow(tenant.store, { status: 'AWAITING_PAYMENT', paymentMethod: 'BANK_QR', paymentStatus: 'PENDING' })
    }
    const error = await appError(place(pickupBody(menu, { paymentMethod: 'BANK_QR' })))
    expect(error).toMatchObject({ code: 'RATE_LIMITED', details: { reason: 'PENDING_TRANSFERS_LIMIT' } })
  })

  it('serialises concurrent checkouts from one phone so the cap cannot be raced', async () => {
    const results = await Promise.allSettled(Array.from({ length: MAX_OPEN_ORDERS_PER_PHONE + 2 }, () => place(pickupBody(menu))))
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(MAX_OPEN_ORDERS_PER_PHONE)
    expect((await getDb().select().from(orders)).length).toBe(MAX_OPEN_ORDERS_PER_PHONE)
  })
})

describe('G — guest self-cancel', () => {
  it('cancels a NEW cash order, records it as the guest and returns the lines to re-order', async () => {
    const { order, token } = await guestOrder()
    // A line whose product was deleted (product_id null) cannot be re-ordered and is skipped.
    await createOrderItem(order, { qty: 3, note: 'ít đá' })
    const result = await cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' })

    expect(result).toEqual({ publicCode: order.publicCode, storeSlug: tenant.store.slug, reorder: [] })
    expect(await rowOf(order.id)).toMatchObject({ status: 'CANCELLED', paymentStatus: 'UNPAID' })
    const [event] = await eventsOf(order.id)
    expect(event).toMatchObject({ eventType: 'CANCELLED', fromState: 'NEW', toState: 'CANCELLED', actorUserId: null })
    expect(event!.metadata).toMatchObject({ by: 'GUEST' })
  })

  it('rebuilds re-order lines from real products', async () => {
    const menu = await seedMenu(tenant.store)
    const { order, token } = await guestOrder()
    const item = await createOrderItem(order, { productId: menu.tea.id, qty: 2, note: null })
    const result = await cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' })
    expect(result.reorder).toEqual([{
      productId: menu.tea.id,
      name: item.nameSnapshot,
      optionValueIds: item.optionsSnapshotJson.map(option => option.valueId),
      quantity: 2,
      note: '',
    }])
  })

  it.each(['PREPARING', 'READY'] as const)('refuses once the kitchen has started (%s)', async (status) => {
    const { order, token } = await guestOrder({ status })
    const error = await appError(cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' }))
    expect(error.code).toBe('STATUS_CONFLICT')
    expect((await rowOf(order.id)).status).toBe(status)
    expect(await eventsOf(order.id)).toHaveLength(0)
  })

  it('refuses a paid order', async () => {
    const { order, token } = await guestOrder({ paymentStatus: 'PAID' })
    expect((await appError(cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' }))).code).toBe('STATUS_CONFLICT')
    expect((await rowOf(order.id)).status).toBe('NEW')
  })

  it('returns NOT_FOUND for an unknown or malformed token', async () => {
    expect((await appError(cancelOrderByGuest(getDb(), generateToken(), { expectedStatus: 'NEW' }))).code).toBe('NOT_FOUND')
    expect((await appError(cancelOrderByGuest(getDb(), 'x', { expectedStatus: 'NEW' }))).code).toBe('NOT_FOUND')
  })

  it('lets exactly one side win when the guest cancels as the kitchen starts the order', async () => {
    // Repeat so both interleavings (cancel first, kitchen first) have a chance to occur.
    for (let round = 0; round < 6; round++) {
      const { order, token } = await guestOrder()
      const [cancel, start] = await Promise.allSettled([
        cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' }),
        changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'NEW', nextStatus: 'PREPARING' }),
      ])
      const final = (await rowOf(order.id)).status
      const outcomes = [cancel, start].map(result => (result.status === 'fulfilled' ? 'won' : (result.reason as AppError).code))
      expect(outcomes.filter(outcome => outcome === 'won')).toHaveLength(1)
      expect(outcomes.filter(outcome => outcome === 'STATUS_CONFLICT')).toHaveLength(1)
      expect(final).toBe(cancel.status === 'fulfilled' ? 'CANCELLED' : 'PREPARING')
      // The loser left no trace: one status event only, from whoever won.
      expect(await eventsOf(order.id)).toHaveLength(1)
    }
  })

  it('rate-limits repeated attempts on one order', async () => {
    const { token } = await guestOrder({ status: 'PREPARING' })
    for (let i = 0; i < 5; i++) expect((await appError(cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' }))).code).toBe('STATUS_CONFLICT')
    expect((await appError(cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' }))).code).toBe('RATE_LIMITED')
  })

  it('cancels an unpaid bank-transfer order and hides its QR', async () => {
    const setup = await createPaymentSetup(tenant)
    const { order, guestToken } = await createAwaitingOrder(setup)
    await cancelOrderByGuest(getDb(), guestToken, { expectedStatus: 'AWAITING_PAYMENT' })
    expect(await rowOf(order.id)).toMatchObject({ status: 'CANCELLED', paymentStatus: 'UNPAID' })
    expect(await getPublicOrderView(getDb(), guestToken)).toMatchObject({ status: 'CANCELLED', qr: null, canGuestCancel: false })
  })

  it('refuses while a transfer for the order has arrived but is not matched yet', async () => {
    const setup = await createPaymentSetup(tenant)
    const { order, attempt, guestToken } = await createAwaitingOrder(setup)
    await recordBankTransaction(getDb(), bankTxInput(setup, { paymentCode: attempt.paymentCode }))
    const error = await appError(cancelOrderByGuest(getDb(), guestToken, { expectedStatus: 'AWAITING_PAYMENT' }))
    expect(error.code).toBe('STATUS_CONFLICT')
    expect((await rowOf(order.id)).status).not.toBe('CANCELLED')
  })

  it('exposes canGuestCancel on the public view', async () => {
    const open = await guestOrder()
    const started = await guestOrder({ status: 'PREPARING' })
    expect((await getPublicOrderView(getDb(), open.token)).canGuestCancel).toBe(true)
    expect((await getPublicOrderView(getDb(), started.token)).canGuestCancel).toBe(false)
  })
})

describe('G6 — board reports guest cancellations', () => {
  it('lists guest cancels but not staff cancels', async () => {
    const byGuest = await guestOrder()
    const byStaff = await createOrderRow(tenant.store)
    await cancelOrderByGuest(getDb(), byGuest.token, { expectedStatus: 'NEW' })
    await cancelOrder(getDb(), ctxOf(), { orderId: byStaff.id, expectedStatus: 'NEW', reason: 'Hết món' })

    const board = await listBoard(getDb(), ctxOf(), { tab: 'new' })
    expect(board.guestCancels).toEqual([{ id: byGuest.order.id, publicCode: byGuest.order.publicCode, dailyNumber: byGuest.order.dailyNumber, at: expect.any(String) }])
  })

  it('never leaks another store\'s cancellations', async () => {
    const other = await createTenant('p1-other')
    const token = generateToken()
    await createOrderRow(other.store, { guestTokenHash: hashToken(token) })
    await cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' })
    expect((await listBoard(getDb(), ctxOf(), { tab: 'new' })).guestCancels).toEqual([])
  })
})
