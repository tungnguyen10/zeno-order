import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { displayLinks, orderEvents, stores } from '../../server/db/schema'
import { listBoard } from '../../server/services/ordering/board'
import { createDisplayLink, getDisplayInfo, getDisplayLive, listDisplayLinks, revokeDisplayLink } from '../../server/services/displays/displays'
import { DISPLAY_LINK_LIMIT } from '../../shared/schemas/displays'
import { AppError } from '../../server/utils/errors'
import { resetDb } from '../support/db'
import { createTable, createTenant } from '../support/fixtures'
import { createOrderItem, createOrderRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant
const BASE = 'https://zeno.test'
const ctxOf = (t: Tenant = tenant): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'OWNER', userId: t.owner.userId })
const tokenOf = (url: string) => url.slice(`${BASE}/tv/`.length)

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(AppError)
  return error as AppError
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('tv')
})
afterAll(closeDb)

describe('TV links', () => {
  it('a link is shown once, stored only as a hash, listed, and stops working once revoked', async () => {
    const link = await createDisplayLink(getDb(), ctxOf(), { kind: 'KITCHEN' }, BASE)
    expect(link).toMatchObject({ kind: 'KITCHEN', name: 'TV bếp', lastSeenAt: null })
    expect(link.url).toMatch(/^https:\/\/zeno\.test\/tv\/[\w-]{43}$/)
    const [row] = await getDb().select().from(displayLinks)
    expect(row!.tokenHash).not.toContain(tokenOf(link.url))
    expect(await listDisplayLinks(getDb(), ctxOf())).toEqual([{ id: link.id, kind: 'KITCHEN', name: 'TV bếp', createdAt: link.createdAt, lastSeenAt: null }])

    expect(await getDisplayInfo(getDb(), tokenOf(link.url))).toEqual({ kind: 'KITCHEN', store: { name: tenant.store.name, slug: tenant.store.slug } })
    // Opening the link marks it as seen (sparsely).
    expect((await listDisplayLinks(getDb(), ctxOf()))[0]!.lastSeenAt).not.toBeNull()

    await revokeDisplayLink(getDb(), ctxOf(), link.id)
    expect(await listDisplayLinks(getDb(), ctxOf())).toEqual([])
    expect((await appError(getDisplayInfo(getDb(), tokenOf(link.url)))).code).toBe('NOT_FOUND')
    expect((await appError(getDisplayLive(getDb(), tokenOf(link.url)))).code).toBe('NOT_FOUND')
    expect((await appError(revokeDisplayLink(getDb(), ctxOf(), link.id))).code).toBe('NOT_FOUND')
  })

  it('rejects malformed tokens, links of a suspended store, and another store revoking it', async () => {
    const link = await createDisplayLink(getDb(), ctxOf(), { kind: 'MENU', name: 'TV quầy' }, BASE)
    for (const token of ['', 'short', `${tokenOf(link.url)}x`, '../../etc', 'a'.repeat(300)]) {
      expect((await appError(getDisplayInfo(getDb(), token))).code).toBe('NOT_FOUND')
    }
    const other = await createTenant('other')
    expect((await appError(revokeDisplayLink(getDb(), ctxOf(other), link.id))).code).toBe('NOT_FOUND')
    expect(await listDisplayLinks(getDb(), ctxOf(other))).toEqual([])
    await getDb().update(stores).set({ status: 'SUSPENDED' }).where(eq(stores.id, tenant.store.id))
    expect((await appError(getDisplayInfo(getDb(), tokenOf(link.url)))).code).toBe('NOT_FOUND')
  })

  it(`allows at most ${DISPLAY_LINK_LIMIT} live links per store, and a revoked one frees a slot`, async () => {
    const links = await Promise.all(Array.from({ length: DISPLAY_LINK_LIMIT + 2 }, () =>
      createDisplayLink(getDb(), ctxOf(), { kind: 'KITCHEN' }, BASE).catch((e: unknown) => e)))
    expect(links.filter(l => l instanceof AppError)).toHaveLength(2)
    await revokeDisplayLink(getDb(), ctxOf(), (links.find(l => !(l instanceof AppError)) as { id: string }).id)
    await expect(createDisplayLink(getDb(), ctxOf(), { kind: 'MENU' }, BASE)).resolves.toMatchObject({ kind: 'MENU' })
  })

  it('the kitchen TV gets the three lanes without any customer data', async () => {
    const link = await createDisplayLink(getDb(), ctxOf(), { kind: 'KITCHEN' }, BASE)
    const fresh = await createOrderRow(tenant.store, { status: 'NEW', customerName: 'Chị Lan', customerPhone: '0912345678' })
    await createOrderItem({ orgId: fresh.orgId, storeId: fresh.storeId, id: fresh.id }, { qty: 2 })
    const cooking = await createOrderRow(tenant.store, { status: 'PREPARING', fulfillmentType: 'DELIVERY', addressSnapshot: '12 Lê Lợi', customerName: 'Anh Minh' })
    const ready = await createOrderRow(tenant.store, { status: 'READY' })
    await getDb().insert(orderEvents).values({ orgId: tenant.org.id, storeId: tenant.store.id, orderId: ready.id, eventType: 'STATUS_CHANGED', fromState: 'PREPARING', toState: 'READY' })
    await createOrderRow(tenant.store, { status: 'COMPLETED' })

    const live = await getDisplayLive(getDb(), tokenOf(link.url))
    if (live.kind !== 'KITCHEN') throw new Error('expected kitchen')
    expect(live.waiting.map(o => o.id)).toEqual([fresh.id])
    expect(live.waiting[0]!.cupsTotal).toBe(2)
    expect(live.preparing.map(o => o.id)).toEqual([cooking.id])
    expect(live.done.map(o => o.id)).toEqual([ready.id])
    expect(live.done[0]!.readyAt).toEqual(expect.any(String))
    const text = JSON.stringify(live)
    for (const secret of ['Chị Lan', '0912345678', 'Anh Minh', '12 Lê Lợi']) expect(text).not.toContain(secret)
    for (const order of [...live.waiting, ...live.preparing, ...live.done]) expect(order.flags).toBeUndefined()
  })

  it('the menu TV gets dine-in orders by table: ready first, no items, no names', async () => {
    const link = await createDisplayLink(getDb(), ctxOf(), { kind: 'MENU' }, BASE)
    const { table: t2 } = await createTable(tenant.store, '02', { displayName: 'Bàn 02' })
    const { table: t5 } = await createTable(tenant.store, '05', { displayName: 'Bàn 05' })
    const at = (min: number) => new Date(Date.now() - min * 60_000)
    const newer = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: t5.id, tableLabel: 'Bàn 05', status: 'NEW', createdAt: at(1) })
    const cooking = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: t5.id, tableLabel: 'Bàn 05', status: 'PREPARING', createdAt: at(10), customerName: 'Lan' })
    await createOrderItem({ orgId: cooking.orgId, storeId: cooking.storeId, id: cooking.id }, { qty: 3, nameSnapshot: 'Trà vải' })
    const served = await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: t2.id, tableLabel: 'Bàn 02', status: 'READY', createdAt: at(20) })
    await createOrderRow(tenant.store, { fulfillmentType: 'DINE_IN', tableId: t2.id, tableLabel: 'Bàn 02', status: 'COMPLETED' })
    await createOrderRow(tenant.store, { fulfillmentType: 'PICKUP', status: 'NEW' })

    const live = await getDisplayLive(getDb(), tokenOf(link.url))
    if (live.kind !== 'MENU') throw new Error('expected menu')
    expect(live.tables.map(o => [o.id, o.tableName, o.status])).toEqual([
      [served.id, 'Bàn 02', 'READY'],
      [cooking.id, 'Bàn 05', 'PREPARING'],
      [newer.id, 'Bàn 05', 'NEW'],
    ])
    expect(live.tables[1]).toMatchObject({ cupsDone: 0, cupsTotal: 3 })
    expect(live.isAcceptingOrders).toBe(tenant.store.isAcceptingOrders)
    expect(JSON.stringify(live)).not.toMatch(/Lan|Trà vải|0912/)
  })
})

describe('board done time', () => {
  it('ready orders on the staff board carry the time the kitchen finished them', async () => {
    const ready = await createOrderRow(tenant.store, { status: 'READY' })
    const finishedAt = new Date(Date.now() - 17 * 60_000)
    await getDb().insert(orderEvents).values({ orgId: tenant.org.id, storeId: tenant.store.id, orderId: ready.id, eventType: 'STATUS_CHANGED', fromState: 'PREPARING', toState: 'READY', createdAt: finishedAt })
    await createOrderRow(tenant.store, { status: 'NEW' })
    const board = await listBoard(getDb(), ctxOf(), { tab: 'ready' })
    expect(board.orders.map(o => [o.id, o.readyAt])).toEqual([[ready.id, finishedAt.toISOString()]])
    const fresh = await listBoard(getDb(), ctxOf(), { tab: 'new' })
    expect(fresh.orders[0]!.readyAt).toBeUndefined()
  })
})
