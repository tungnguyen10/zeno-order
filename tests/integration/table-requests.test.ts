import { and, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents } from '../../server/db/schema'
import { listBoard } from '../../server/services/ordering/board'
import { getPublicOrderView } from '../../server/services/ordering/public-view'
import { createTableRequest, listOpenTableRequests, resolveTableRequest } from '../../server/services/ordering/table-requests'
import { AppError } from '../../server/utils/errors'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { resetDb } from '../support/db'
import { addStaff, createTable, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant

const ctxOf = (t: Tenant = tenant, role: 'OWNER' | 'STAFF' = 'OWNER', userId = t.owner.userId): StoreContext => ({
  orgId: t.org.id, storeId: t.store.id, role, userId,
})
const scopeOf = (t: Tenant = tenant) => ({ orgId: t.org.id, storeId: t.store.id })

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(AppError)
  return error as AppError
}

/** Đơn tại bàn khách mở được bằng link theo dõi. */
async function tableOrder(t: Tenant = tenant, over: Parameters<typeof createOrderRow>[1] = {}) {
  const { table } = await createTable(t.store, `T${Math.floor(Math.random() * 1e6)}`, { displayName: 'Bàn 05' })
  const token = generateToken()
  const order = await createOrderRow(t.store, {
    fulfillmentType: 'DINE_IN', tableId: table.id, tableLabel: table.displayName, guestTokenHash: hashToken(token), ...over,
  })
  return { order, token, table }
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('tr')
})
afterAll(closeDb)

describe('guest table requests', () => {
  it('a dine-in guest calls staff; the board and the guest page both show it until staff marks it done', async () => {
    const { order, token } = await tableOrder()
    const created = await createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })
    expect(created).toMatchObject({ kind: 'CALL_STAFF', alreadyOpen: false })

    const board = await listBoard(getDb(), ctxOf(), { tab: 'new' })
    expect(board.tableRequests).toEqual([{
      id: expect.any(String), orderId: order.id, publicCode: order.publicCode, dailyNumber: order.dailyNumber,
      tableName: 'Bàn 05', kind: 'CALL_STAFF', at: created.at,
    }])
    expect((await getPublicOrderView(getDb(), token)).openRequests).toEqual(['CALL_STAFF'])

    const staff = await addStaff(tenant.store)
    await resolveTableRequest(getDb(), ctxOf(tenant, 'STAFF', staff.userId), board.tableRequests![0]!.id)
    expect((await listBoard(getDb(), ctxOf(), { tab: 'new' })).tableRequests).toEqual([])
    expect((await getPublicOrderView(getDb(), token)).openRequests).toEqual([])

    const events = await getDb().select().from(orderEvents).where(eq(orderEvents.orderId, order.id))
    expect(events.map(event => [event.eventType, event.actorUserId, event.toState])).toEqual(expect.arrayContaining([
      ['TABLE_REQUEST', null, null],
      ['TABLE_REQUEST_DONE', staff.userId, null],
    ]))
  })

  it('pressing again while a request of the same kind is open does not create another one', async () => {
    const { order, token } = await tableOrder()
    await createTableRequest(getDb(), token, { kind: 'BILL' })
    const again = await createTableRequest(getDb(), token, { kind: 'BILL' })
    expect(again.alreadyOpen).toBe(true)
    await Promise.all([1, 2, 3].map(() => createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })))
    const rows = await getDb().select().from(orderEvents)
      .where(and(eq(orderEvents.orderId, order.id), eq(orderEvents.eventType, 'TABLE_REQUEST')))
    expect(rows.map(row => row.metadata.kind).sort()).toEqual(['BILL', 'CALL_STAFF'])
    expect((await getPublicOrderView(getDb(), token)).openRequests?.sort()).toEqual(['BILL', 'CALL_STAFF'])
  })

  it('after staff handled it, the guest can call again', async () => {
    const { token } = await tableOrder()
    await createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })
    const [first] = await listOpenTableRequests(getDb(), scopeOf())
    await resolveTableRequest(getDb(), ctxOf(), first!.id)
    await resolveTableRequest(getDb(), ctxOf(), first!.id) // hai máy cùng bấm "Xong"
    const again = await createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })
    expect(again.alreadyOpen).toBe(false)
    expect(await listOpenTableRequests(getDb(), scopeOf())).toHaveLength(1)
    const done = await getDb().select().from(orderEvents).where(eq(orderEvents.eventType, 'TABLE_REQUEST_DONE'))
    expect(done).toHaveLength(1)
  })

  it('refuses takeaway orders, cancelled orders, unknown tokens, and old links', async () => {
    const pickupToken = generateToken()
    await createOrderRow(tenant.store, { fulfillmentType: 'PICKUP', guestTokenHash: hashToken(pickupToken) })
    expect((await appError(createTableRequest(getDb(), pickupToken, { kind: 'CALL_STAFF' }))).code).toBe('MODE_DISABLED')

    const cancelled = await tableOrder(tenant, { status: 'CANCELLED' })
    expect((await appError(createTableRequest(getDb(), cancelled.token, { kind: 'BILL' }))).code).toBe('STATUS_CONFLICT')

    const old = await tableOrder(tenant, { createdAt: new Date(Date.now() - 13 * 3_600_000) })
    expect((await appError(createTableRequest(getDb(), old.token, { kind: 'CALL_STAFF' }))).code).toBe('STATUS_CONFLICT')

    expect((await appError(createTableRequest(getDb(), 'short', { kind: 'CALL_STAFF' }))).code).toBe('NOT_FOUND')
    expect((await appError(createTableRequest(getDb(), generateToken(), { kind: 'CALL_STAFF' }))).code).toBe('NOT_FOUND')
    expect(await listOpenTableRequests(getDb(), scopeOf())).toEqual([])
  })

  it('limits how often one order can call', async () => {
    const { token } = await tableOrder()
    const [request] = await Promise.all([createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })])
    expect(request.alreadyOpen).toBe(false)
    for (let i = 0; i < 7; i++) await createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })
    expect((await appError(createTableRequest(getDb(), token, { kind: 'CALL_STAFF' }))).code).toBe('RATE_LIMITED')
  })

  it('a request older than 30 minutes is no longer shown', async () => {
    const { token } = await tableOrder()
    await createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })
    expect(await listOpenTableRequests(getDb(), scopeOf(), new Date(Date.now() + 31 * 60_000))).toEqual([])
  })

  it('never leaks another store\'s requests, and staff cannot resolve another store\'s request', async () => {
    const other = await createTenant('tr-other')
    const { token } = await tableOrder(other)
    await createTableRequest(getDb(), token, { kind: 'BILL' })
    expect(await listOpenTableRequests(getDb(), scopeOf())).toEqual([])
    const [foreign] = await listOpenTableRequests(getDb(), scopeOf(other))
    expect((await appError(resolveTableRequest(getDb(), ctxOf(), foreign!.id))).code).toBe('NOT_FOUND')
    expect(await listOpenTableRequests(getDb(), scopeOf(other))).toHaveLength(1)
  })
})
