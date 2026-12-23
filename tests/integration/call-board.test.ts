import { and, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { toVnDate } from '#shared/vn-date'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orders } from '../../server/db/schema'
import { callOrderNumber, getCallBoard } from '../../server/services/ordering/call-board'
import { changeOrderStatus } from '../../server/services/ordering/change-status'
import { AppError } from '../../server/utils/errors'
import { RATE_POLICIES } from '../../server/utils/rate-limit-policies'
import { findForbiddenKeys } from '../support/json'
import { resetDb } from '../support/db'
import { addStaff, createStore, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant

const ctxOf = (t: Tenant = tenant, userId = t.owner.userId, storeId = t.store.id): StoreContext => ({ orgId: t.org.id, storeId, role: 'OWNER', userId })
const order = (over: Parameters<typeof createOrderRow>[1] = {}) => createOrderRow(tenant.store, { fulfillmentType: 'PICKUP', status: 'PREPARING', ...over })
/** Đi đúng đường bếp bấm "Đã xong", để có sự kiện sang READY. */
async function readyOrder(over: Parameters<typeof createOrderRow>[1] = {}) {
  const row = await order(over)
  await changeOrderStatus(getDb(), ctxOf(), { orderId: row.id, expectedStatus: 'PREPARING', nextStatus: 'READY' })
  return row
}
async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(AppError)
  return error as AppError
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('call')
})

afterAll(async () => {
  await closeDb()
})

describe('A8 — getCallBoard', () => {
  it('lists today\'s pickup orders being made and ready, numbers only', async () => {
    const making = await order({ customerName: 'Lan', customerPhone: '0912345678' })
    const done = await readyOrder()
    await order({ status: 'NEW' })
    await order({ status: 'COMPLETED' })
    await order({ fulfillmentType: 'DINE_IN', customerPhone: null })
    await order({ fulfillmentType: 'DELIVERY', addressSnapshot: '12 Lê Lợi' })

    const board = await getCallBoard(getDb(), ctxOf())
    expect(board.preparing).toEqual([{ id: making.id, dailyNumber: making.dailyNumber, readyAt: null, lastCalledAt: null }])
    expect(board.ready).toEqual([{ id: done.id, dailyNumber: done.dailyNumber, readyAt: expect.any(String), lastCalledAt: null }])
    expect(findForbiddenKeys(board)).toEqual([])
    expect(JSON.stringify(board)).not.toMatch(/Lan|0912345678|customer/i)
  })

  it('only shows today in Vietnam time', async () => {
    await order({ orderDate: '2026-01-01', dailyNumber: 1, orderNumber: '260101-0001' })
    const today = await order()
    expect(toVnDate(new Date())).toBe(today.orderDate)
    expect((await getCallBoard(getDb(), ctxOf())).preparing.map(i => i.id)).toEqual([today.id])
  })

  it('takes readyAt from the READY event, not from updated_at, and lists the newest ready first', async () => {
    const first = await readyOrder()
    const second = await readyOrder()
    await getDb().update(orderEvents).set({ createdAt: new Date(Date.now() - 12 * 60_000) })
      .where(and(eq(orderEvents.orderId, first.id), eq(orderEvents.toState, 'READY')))
    // Đánh dấu đã thu tiền đổi updated_at nhưng không được đổi thời gian chờ.
    await getDb().update(orders).set({ paymentStatus: 'PAID' }).where(eq(orders.id, first.id))

    const board = await getCallBoard(getDb(), ctxOf())
    expect(board.ready.map(i => i.id)).toEqual([second.id, first.id])
    expect(Date.now() - Date.parse(board.ready[1]!.readyAt!)).toBeGreaterThan(11 * 60_000)
  })

  it('never shows another store\'s numbers', async () => {
    await readyOrder()
    const other = await createStore(tenant.org.id, 'call-b')
    expect(await getCallBoard(getDb(), ctxOf(tenant, tenant.owner.userId, other.id))).toMatchObject({ preparing: [], ready: [] })
  })
})

describe('A10 — callOrderNumber', () => {
  it('records the call, logs who called, and does not reset the ready time', async () => {
    const staff = await addStaff(tenant.store)
    const done = await readyOrder()
    const before = (await getCallBoard(getDb(), ctxOf())).ready[0]!

    const result = await callOrderNumber(getDb(), ctxOf(tenant, staff.userId), done.id)
    expect(result).toMatchObject({ id: done.id, dailyNumber: done.dailyNumber, lastCalledAt: expect.any(String) })

    const after = (await getCallBoard(getDb(), ctxOf())).ready[0]!
    expect(after.lastCalledAt).toBe(result.lastCalledAt)
    expect(after.readyAt).toBe(before.readyAt)
    const [event] = await getDb().select().from(orderEvents).where(and(eq(orderEvents.orderId, done.id), eq(orderEvents.eventType, 'CALLED')))
    expect(event).toMatchObject({ actorUserId: staff.userId, fromState: null, toState: null })
  })

  it('refuses orders that are not ready pickup orders', async () => {
    const making = await order()
    const dineIn = await order({ fulfillmentType: 'DINE_IN', customerPhone: null })
    await changeOrderStatus(getDb(), ctxOf(), { orderId: dineIn.id, expectedStatus: 'PREPARING', nextStatus: 'READY' })
    expect((await appError(callOrderNumber(getDb(), ctxOf(), making.id))).code).toBe('STATUS_CONFLICT')
    expect((await appError(callOrderNumber(getDb(), ctxOf(), dineIn.id))).code).toBe('STATUS_CONFLICT')
  })

  it('treats another store\'s order as not found', async () => {
    const done = await readyOrder()
    const other = await createStore(tenant.org.id, 'call-c')
    expect((await appError(callOrderNumber(getDb(), ctxOf(tenant, tenant.owner.userId, other.id), done.id))).code).toBe('NOT_FOUND')
  })

  it(`allows ${RATE_POLICIES.callNumber.limit} calls per order, then rate-limits`, async () => {
    const done = await readyOrder()
    for (let i = 0; i < RATE_POLICIES.callNumber.limit; i++) await callOrderNumber(getDb(), ctxOf(), done.id)
    expect((await appError(callOrderNumber(getDb(), ctxOf(), done.id))).code).toBe('RATE_LIMITED')
    const calls = await getDb().select().from(orderEvents).where(and(eq(orderEvents.orderId, done.id), eq(orderEvents.eventType, 'CALLED')))
    expect(calls).toHaveLength(RATE_POLICIES.callNumber.limit)
  })
})
