import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderCupProgress, orderEvents, orders } from '../../server/db/schema'
import { getOrderDetail, listBoard, searchStoreOrders } from '../../server/services/ordering/board'
import { changeOrderStatus } from '../../server/services/ordering/change-status'
import { setCupDone } from '../../server/services/ordering/cup-progress'
import { cancelOrderByGuest } from '../../server/services/ordering/guest-cancel'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderItem, createOrderRow } from '../support/order-fixtures'

// Giai đoạn 2 bước 10 (F2–F4): bếp tick từng ly.

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant
let staffId: string
const ctxOf = (t: Tenant = tenant, userId = staffId, role: 'OWNER' | 'STAFF' = 'STAFF'): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role, userId })

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('cups')
  staffId = (await addStaff(tenant.store)).userId
})

afterAll(async () => {
  await closeDb()
})

const statusOf = async (id: string) => (await getDb().select().from(orders).where(eq(orders.id, id)))[0]!.status
const eventsOf = (id: string) => getDb().select().from(orderEvents).where(eq(orderEvents.orderId, id)).orderBy(asc(orderEvents.createdAt), asc(orderEvents.id))
const progressOf = (id: string) => getDb().select().from(orderCupProgress).where(eq(orderCupProgress.orderId, id)).orderBy(asc(orderCupProgress.cupNo))
const tick = (orderId: string, cupNo: number, done = true, ctx = ctxOf()) => setCupDone(getDb(), ctx, { orderId, cupNo, done })

/** "2× Trà đào, 1× Bạc xỉu, 2× Trà vải": ly 1–2 Trà đào, ly 3 Bạc xỉu, ly 4–5 Trà vải. */
async function fiveCupOrder(over: Parameters<typeof createOrderRow>[1] = {}) {
  const order = await createOrderRow(tenant.store, { fulfillmentType: 'PICKUP', ...over })
  // Chèn lệch thứ tự để chắc số ly theo `position`, không theo thứ tự ghi.
  const vai = await createOrderItem(order, { nameSnapshot: 'Trà vải', qty: 2, position: 2 })
  const dao = await createOrderItem(order, { nameSnapshot: 'Trà đào', qty: 2, position: 0 })
  const bacXiu = await createOrderItem(order, { nameSnapshot: 'Bạc xỉu', qty: 1, position: 1 })
  return { order, dao, bacXiu, vai }
}

describe('setCupDone', () => {
  it('first tick of a NEW order: records the cup, ITEM_DONE and NEW → PREPARING by the same person', async () => {
    const { order, bacXiu } = await fiveCupOrder()
    const result = await tick(order.id, 3)
    expect(result).toEqual({ id: order.id, status: 'PREPARING', paymentStatus: 'UNPAID', cupNo: 3, done: true, cupsDone: 1, cupsTotal: 5 })
    expect(await progressOf(order.id)).toEqual([expect.objectContaining({ cupNo: 3, orderItemId: bacXiu.id, doneBy: staffId, storeId: tenant.store.id })])
    expect((await eventsOf(order.id)).map(e => [e.eventType, e.fromState, e.toState, e.actorUserId, e.metadata])).toEqual([
      ['ITEM_DONE', null, null, staffId, { cupNo: 3, itemId: bacXiu.id }],
      ['STATUS_CHANGED', 'NEW', 'PREPARING', staffId, {}],
    ])
  })

  it('maps cup numbers by line position, then quantity', async () => {
    const { order, dao, bacXiu, vai } = await fiveCupOrder()
    for (const cupNo of [1, 2, 3, 4]) await tick(order.id, cupNo)
    expect((await progressOf(order.id)).map(row => row.orderItemId)).toEqual([dao.id, dao.id, bacXiu.id, vai.id])
  })

  it('last tick moves PREPARING → READY once, and the board shows every cup done', async () => {
    const { order } = await fiveCupOrder()
    for (const cupNo of [5, 1, 4, 2]) expect((await tick(order.id, cupNo)).status).toBe('PREPARING')
    const last = await tick(order.id, 3)
    expect(last).toMatchObject({ status: 'READY', cupsDone: 5, cupsTotal: 5 })
    const moves = (await eventsOf(order.id)).filter(e => e.eventType === 'STATUS_CHANGED').map(e => `${e.fromState}→${e.toState}`)
    expect(moves).toEqual(['NEW→PREPARING', 'PREPARING→READY'])
  })

  it('a one-cup NEW order writes NEW → PREPARING then PREPARING → READY, in that order on the timeline', async () => {
    const order = await createOrderRow(tenant.store, { fulfillmentType: 'PICKUP' })
    await createOrderItem(order, { qty: 1 })
    expect(await tick(order.id, 1)).toMatchObject({ status: 'READY', cupsDone: 1, cupsTotal: 1 })
    const detail = await getOrderDetail(getDb(), ctxOf(), order.id)
    expect(detail.events.map(e => [e.eventType, e.fromState, e.toState])).toEqual([
      ['ITEM_DONE', null, null],
      ['STATUS_CHANGED', 'NEW', 'PREPARING'],
      ['STATUS_CHANGED', 'PREPARING', 'READY'],
    ])
  })

  it('unticking records ITEM_UNDONE and keeps PREPARING even at 0/N (guests cannot cancel a started order)', async () => {
    const { order, dao } = await fiveCupOrder()
    await tick(order.id, 1)
    expect(await tick(order.id, 1, false)).toEqual({ id: order.id, status: 'PREPARING', paymentStatus: 'UNPAID', cupNo: 1, done: false, cupsDone: 0, cupsTotal: 5 })
    expect(await progressOf(order.id)).toEqual([])
    expect((await eventsOf(order.id)).at(-1)).toMatchObject({ eventType: 'ITEM_UNDONE', actorUserId: staffId, metadata: { cupNo: 1, itemId: dao.id } })
    expect(await statusOf(order.id)).toBe('PREPARING')
  })

  it('is idempotent: ticking a done cup or unticking an open one writes nothing', async () => {
    const { order } = await fiveCupOrder()
    await tick(order.id, 2)
    const before = (await eventsOf(order.id)).length
    expect(await tick(order.id, 2)).toMatchObject({ status: 'PREPARING', done: true, cupsDone: 1 })
    expect(await tick(order.id, 4, false)).toMatchObject({ status: 'PREPARING', done: false, cupsDone: 1 })
    expect(await eventsOf(order.id)).toHaveLength(before)
    expect(await progressOf(order.id)).toHaveLength(1)
  })

  it.each([0, 6, 99])('cup %i outside 1..N is NOT_FOUND', async (cupNo) => {
    const { order } = await fiveCupOrder()
    await expect(tick(order.id, cupNo)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await statusOf(order.id)).toBe('NEW')
  })

  it.each(['READY', 'DELIVERING', 'COMPLETED', 'CANCELLED', 'AWAITING_PAYMENT'] as const)(
    'refuses ticks and unticks once the order is %s',
    async (status) => {
      const { order } = await fiveCupOrder({ status })
      for (const done of [true, false]) {
        await expect(tick(order.id, 1, done)).rejects.toMatchObject({ code: 'STATUS_CONFLICT', details: { currentStatus: status } })
      }
      expect(await progressOf(order.id)).toEqual([])
      expect(await eventsOf(order.id)).toEqual([])
    },
  )

  it('another store\'s order is NOT_FOUND and untouched', async () => {
    const other = await createTenant('cups-other')
    const order = await createOrderRow(other.store)
    await createOrderItem(order, { qty: 1 })
    await expect(tick(order.id, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await progressOf(order.id)).toEqual([])
  })

  it('two people ticking the last two cups at once: READY exactly once', async () => {
    const { order } = await fiveCupOrder()
    for (const cupNo of [1, 2, 3]) await tick(order.id, cupNo)
    const owner = ctxOf(tenant, tenant.owner.userId, 'OWNER')
    const results = await Promise.all([tick(order.id, 4), tick(order.id, 5, true, owner)])
    expect(results.map(r => r.status).sort()).toEqual(['PREPARING', 'READY'])
    expect(await statusOf(order.id)).toBe('READY')
    expect((await eventsOf(order.id)).filter(e => e.toState === 'READY')).toHaveLength(1)
    expect(await progressOf(order.id)).toHaveLength(5)
  })

  it('a first tick racing a guest cancel: either the cancel wins and nothing is ticked, or the kitchen wins and the guest is refused', async () => {
    const token = generateToken()
    const { order } = await fiveCupOrder({ guestTokenHash: hashToken(token) })
    const [kitchen, guest] = await Promise.allSettled([tick(order.id, 1), cancelOrderByGuest(getDb(), token, { expectedStatus: 'NEW' })])
    const status = await statusOf(order.id)
    if (status === 'CANCELLED') {
      expect(guest.status).toBe('fulfilled')
      expect(kitchen).toMatchObject({ status: 'rejected', reason: { code: 'STATUS_CONFLICT' } })
      expect(await progressOf(order.id)).toEqual([])
    }
    else {
      expect(status).toBe('PREPARING')
      expect(kitchen.status).toBe('fulfilled')
      expect(guest).toMatchObject({ status: 'rejected', reason: { code: 'STATUS_CONFLICT' } })
      expect(await progressOf(order.id)).toHaveLength(1)
    }
  })
})

describe('cups in the board, detail and search DTOs (F2)', () => {
  it('numbers cups across the order and marks the ticked ones', async () => {
    const { order, dao, bacXiu, vai } = await fiveCupOrder()
    await tick(order.id, 2)
    await tick(order.id, 4)
    const board = await listBoard(getDb(), ctxOf(), { tab: 'doing' })
    const dto = board.orders.find(o => o.id === order.id)!
    expect(dto).toMatchObject({ cupsDone: 2, cupsTotal: 5 })
    expect(dto.items.map(item => [item.id, item.position, item.cups])).toEqual([
      [dao.id, 0, [{ cupNo: 1, done: false }, { cupNo: 2, done: true }]],
      [bacXiu.id, 1, [{ cupNo: 3, done: false }]],
      [vai.id, 2, [{ cupNo: 4, done: true }, { cupNo: 5, done: false }]],
    ])
    expect((await getOrderDetail(getDb(), ctxOf(), order.id)).order).toMatchObject({ cupsDone: 2, cupsTotal: 5 })
    const found = (await searchStoreOrders(getDb(), ctxOf(), order.orderNumber)).orders.find(o => o.id === order.id)
    expect(found).toMatchObject({ cupsDone: 2, cupsTotal: 5 })
  })

  it('"Xong cả đơn" (F4) stays the status button; READY counts every cup done without rows', async () => {
    const { order } = await fiveCupOrder()
    await tick(order.id, 1)
    await changeOrderStatus(getDb(), ctxOf(), { orderId: order.id, expectedStatus: 'PREPARING', nextStatus: 'READY' })
    expect(await progressOf(order.id)).toHaveLength(1)
    const detail = await getOrderDetail(getDb(), ctxOf(), order.id)
    expect(detail.order).toMatchObject({ status: 'READY', cupsDone: 5, cupsTotal: 5 })
    expect(detail.order.items.flatMap(item => item.cups).every(cup => cup.done)).toBe(true)
  })

  it('an old order without progress rows reads as all done once READY, none done while NEW', async () => {
    const { order: ready } = await fiveCupOrder({ status: 'COMPLETED' })
    const { order: fresh } = await fiveCupOrder()
    expect((await getOrderDetail(getDb(), ctxOf(), ready.id)).order).toMatchObject({ cupsDone: 5, cupsTotal: 5 })
    expect((await getOrderDetail(getDb(), ctxOf(), fresh.id)).order).toMatchObject({ cupsDone: 0, cupsTotal: 5 })
  })
})
