import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orders } from '../../server/db/schema'
import { transitionInTx, type TransitionInTxInput } from '../../server/services/ordering/order-transition'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'

// Lõi chuyển trạng thái tách từ changeOrderStatus (Giai đoạn 2 bước 9), dùng lại cho tick từng ly (F3).

type Tenant = Awaited<ReturnType<typeof createTenant>>
const scopeOf = (t: Tenant) => ({ orgId: t.org.id, storeId: t.store.id })

beforeEach(async () => {
  await resetDb()
})

afterAll(async () => {
  await closeDb()
})

const statusOf = async (id: string) => (await getDb().select().from(orders).where(eq(orders.id, id)))[0]!.status
const eventsOf = (id: string) => getDb().select().from(orderEvents).where(eq(orderEvents.orderId, id))

async function setup() {
  const t = await createTenant('trans')
  const staff = await addStaff(t.store)
  const order = await createOrderRow(t.store, { fulfillmentType: 'PICKUP' })
  const input = (over: Partial<TransitionInTxInput> = {}): TransitionInTxInput => ({
    orderId: order.id, from: 'NEW', fulfillmentType: 'PICKUP', to: 'PREPARING', actorUserId: staff.userId, actorRole: 'STAFF', ...over,
  })
  return { t, staff, order, input }
}

describe('transitionInTx', () => {
  it('changes the status and records STATUS_CHANGED with the actor', async () => {
    const { t, staff, order, input } = await setup()
    const result = await getDb().transaction(tx => transitionInTx(tx, scopeOf(t), input()))
    expect(result).toMatchObject({ id: order.id, status: 'PREPARING' })
    expect(await eventsOf(order.id)).toEqual([
      expect.objectContaining({ eventType: 'STATUS_CHANGED', fromState: 'NEW', toState: 'PREPARING', actorUserId: staff.userId, storeId: t.store.id }),
    ])
  })

  it('chains two steps in one transaction (a one-cup order going NEW → PREPARING → READY)', async () => {
    const { t, order, input } = await setup()
    await getDb().transaction(async (tx) => {
      await transitionInTx(tx, scopeOf(t), input())
      await transitionInTx(tx, scopeOf(t), input({ from: 'PREPARING', to: 'READY' }))
    })
    expect(await statusOf(order.id)).toBe('READY')
    expect((await eventsOf(order.id)).map(e => [e.fromState, e.toState])).toEqual(expect.arrayContaining([['NEW', 'PREPARING'], ['PREPARING', 'READY']]))
  })

  it.each([
    ['CANCELLED', 'NEW'],
    ['COMPLETED', 'NEW'],
    ['NEW', 'PREPARING'],
  ] as const)('rejects %s from %s without touching the order', async (to, from) => {
    const { t, order, input } = await setup()
    if (from !== 'NEW') await getDb().update(orders).set({ status: from }).where(eq(orders.id, order.id))
    await expect(getDb().transaction(tx => transitionInTx(tx, scopeOf(t), input({ from, to }))))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'TRANSITION_NOT_ALLOWED', from, to } })
    expect(await statusOf(order.id)).toBe(from)
    expect(await eventsOf(order.id)).toEqual([])
  })

  it('returns STATUS_CONFLICT with the latest status when the order moved since it was read', async () => {
    const { t, order, input } = await setup()
    await getDb().update(orders).set({ status: 'CANCELLED' }).where(eq(orders.id, order.id))
    await expect(getDb().transaction(tx => transitionInTx(tx, scopeOf(t), input())))
      .rejects.toMatchObject({ code: 'STATUS_CONFLICT', details: { currentStatus: 'CANCELLED' } })
    expect(await eventsOf(order.id)).toEqual([])
  })

  it('does not reach another store\'s order', async () => {
    const { order, input } = await setup()
    const other = await createTenant('trans-other')
    await expect(getDb().transaction(tx => transitionInTx(tx, scopeOf(other), input())))
      .rejects.toMatchObject({ code: 'STATUS_CONFLICT', details: { currentStatus: null } })
    expect(await statusOf(order.id)).toBe('NEW')
  })

  it('rolls back with the caller\'s transaction', async () => {
    const { t, order, input } = await setup()
    await expect(getDb().transaction(async (tx) => {
      await transitionInTx(tx, scopeOf(t), input())
      throw new Error('caller failed')
    })).rejects.toThrow('caller failed')
    expect(await statusOf(order.id)).toBe('NEW')
    expect(await eventsOf(order.id)).toEqual([])
  })
})
