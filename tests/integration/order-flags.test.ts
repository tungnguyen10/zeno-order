import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { insertOrderEvent } from '../../server/repositories/orders'
import { listBoard } from '../../server/services/ordering/board'
import { resetDb } from '../support/db'
import { createTable, createTenant } from '../support/fixtures'
import { createOrderItem, createOrderRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant
const ctxOf = (t: Tenant = tenant): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'OWNER', userId: t.owner.userId })
const scopeOf = (t: Tenant = tenant) => ({ orgId: t.org.id, storeId: t.store.id })

const flagsOf = async (tab: Parameters<typeof listBoard>[2]['tab'], id: string, t: Tenant = tenant) =>
  (await listBoard(getDb(), ctxOf(t), { tab })).orders.find(order => order.id === id)?.flags

/** A guest cancelling their own order: status CANCELLED plus the GUEST event, like cancelOrderByGuest writes it. */
async function guestCancel(phone: string, t: Tenant = tenant, createdAt = new Date()) {
  const order = await createOrderRow(t.store, { status: 'CANCELLED', customerPhone: phone, createdAt })
  await insertOrderEvent(getDb(), scopeOf(t), { orderId: order.id, actorUserId: null, eventType: 'CANCELLED', fromState: 'NEW', toState: 'CANCELLED', metadata: { by: 'GUEST' } })
  return order
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('flags')
})

afterAll(async () => {
  await closeDb()
})

describe('board flags: table with several open orders', () => {
  it('counts the open orders of the same table, on each of them', async () => {
    const { table } = await createTable(tenant.store, 'A1')
    const first = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null, status: 'NEW' })
    const second = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null, status: 'PREPARING' })
    expect(await flagsOf('new', first.id)).toEqual([{ kind: 'TABLE_MULTI', count: 2 }])
    expect(await flagsOf('doing', second.id)).toEqual([{ kind: 'TABLE_MULTI', count: 2 }])
  })

  it('does not count finished, cancelled or unpaid-transfer orders, nor other tables', async () => {
    const { table } = await createTable(tenant.store, 'A1')
    const { table: other } = await createTable(tenant.store, 'B2')
    const live = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null })
    await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null, status: 'COMPLETED', paymentStatus: 'PAID' })
    await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null, status: 'CANCELLED' })
    await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null, status: 'AWAITING_PAYMENT', paymentMethod: 'BANK_QR', paymentStatus: 'PENDING' })
    await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: other.id, customerPhone: null })
    expect(await flagsOf('new', live.id)).toEqual([])
  })

  it('does not mix up tables of another store', async () => {
    const other = await createTenant('flags-other')
    const { table } = await createTable(tenant.store, 'A1')
    const { table: foreign } = await createTable(other.store, 'A1')
    const mine = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null })
    await createOrderRow(other.store, { fulfillmentType: 'DINE_IN', tableId: foreign.id, customerPhone: null })
    expect(await flagsOf('new', mine.id)).toEqual([])
  })
})

describe('board flags: phone that keeps cancelling', () => {
  it('flags the open order of a phone that cancelled twice today', async () => {
    await guestCancel('0911111111')
    await guestCancel('0911111111')
    const open = await createOrderRow(tenant.store, { customerPhone: '0911111111' })
    expect(await flagsOf('new', open.id)).toEqual([{ kind: 'PHONE_CANCELS', count: 2 }])
  })

  it('stays quiet after a single cancel, for another phone, or for a cancel made by staff', async () => {
    await guestCancel('0922222222')
    const order = await createOrderRow(tenant.store, { customerPhone: '0922222222' })
    expect(await flagsOf('new', order.id)).toEqual([])

    // Two cancels by staff for the same phone (e.g. sold out) say nothing about the guest.
    for (let i = 0; i < 2; i++) {
      const staffCancelled = await createOrderRow(tenant.store, { status: 'CANCELLED', customerPhone: '0933333333' })
      await insertOrderEvent(getDb(), scopeOf(), { orderId: staffCancelled.id, actorUserId: tenant.owner.userId, eventType: 'CANCELLED', fromState: 'NEW', toState: 'CANCELLED', metadata: { by: 'STAFF', reason: 'Hết món' } })
    }
    const other = await createOrderRow(tenant.store, { customerPhone: '0933333333' })
    expect(await flagsOf('new', other.id)).toEqual([])
  })

  it('only counts cancels made today (Vietnam time), not yesterday\'s', async () => {
    const yesterday = new Date(Date.now() - 2 * 86_400_000)
    const old = await guestCancel('0944444444', tenant, yesterday)
    await getDb().execute(sql`update order_events set created_at = ${yesterday.toISOString()}::timestamptz where order_id = ${old.id}::uuid`)
    await guestCancel('0944444444')
    const open = await createOrderRow(tenant.store, { customerPhone: '0944444444' })
    expect(await flagsOf('new', open.id)).toEqual([])
  })

  it('never counts another store\'s cancels', async () => {
    const other = await createTenant('flags-other-cancels')
    await guestCancel('0955555555', other)
    await guestCancel('0955555555', other)
    const mine = await createOrderRow(tenant.store, { customerPhone: '0955555555' })
    expect(await flagsOf('new', mine.id)).toEqual([])
  })
})

describe('board flags: large orders', () => {
  it('flags by total and by number of portions', async () => {
    const rich = await createOrderRow(tenant.store, { totalVnd: 1_000_000, customerPhone: null })
    const many = await createOrderRow(tenant.store, { customerPhone: null })
    await createOrderItem(many, { qty: 20, lineTotalVnd: 20_000 })
    await createOrderItem(many, { qty: 10, lineTotalVnd: 10_000 })
    const small = await createOrderRow(tenant.store, { customerPhone: null })
    await createOrderItem(small, { qty: 29, lineTotalVnd: 29_000 })
    const board = await listBoard(getDb(), ctxOf(), { tab: 'new' })
    const flags = (id: string) => board.orders.find(order => order.id === id)!.flags
    expect(flags(rich.id)).toEqual([{ kind: 'LARGE_ORDER' }])
    expect(flags(many.id)).toEqual([{ kind: 'LARGE_ORDER' }])
    expect(flags(small.id)).toEqual([])
  })

  it('gives no flags to orders in the completed/cancelled tab, however big', async () => {
    const done = await createOrderRow(tenant.store, { status: 'COMPLETED', paymentStatus: 'PAID', totalVnd: 5_000_000 })
    expect(await flagsOf('other', done.id)).toEqual([])
  })
})

describe('board flags: one response, several kinds', () => {
  it('returns an empty list (not undefined) for an unflagged order, so clients can rely on the field', async () => {
    const plain = await createOrderRow(tenant.store, { customerPhone: null })
    expect(await flagsOf('new', plain.id)).toEqual([])
  })

  it('combines flags and keeps the ordering table, phone, size', async () => {
    const { table } = await createTable(tenant.store, 'A1')
    await guestCancel('0966666666')
    await guestCancel('0966666666')
    await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: null })
    const big = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: table.id, customerPhone: '0966666666', totalVnd: 1_500_000 })
    expect(await flagsOf('new', big.id)).toEqual([
      { kind: 'TABLE_MULTI', count: 2 },
      { kind: 'PHONE_CANCELS', count: 2 },
      { kind: 'LARGE_ORDER' },
    ])
  })
})
