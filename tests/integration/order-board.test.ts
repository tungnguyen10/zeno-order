import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { OrderStatus } from '../../shared/enums'
import type { BoardTab } from '../../shared/order-flow'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { insertOrderEvent } from '../../server/repositories/orders'
import { decodeCursor, encodeCursor, getOrderDetail, listBoard } from '../../server/services/ordering/board'
import { changeOrderStatus } from '../../server/services/ordering/change-status'
import { ACTIVE_ORDER_MAX_AGE_MS } from '../../server/services/ordering/constants'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderItem, createOrderRow, createPaymentRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
const ctxOf = (tenant: Tenant, role: 'OWNER' | 'STAFF' = 'OWNER', userId = tenant.owner.userId): StoreContext => ({
  orgId: tenant.org.id, storeId: tenant.store.id, role, userId,
})

beforeEach(async () => {
  await resetDb()
})

afterAll(async () => {
  await closeDb()
})

describe('listBoard tabs', () => {
  it('puts each status in exactly one tab and keeps AWAITING_PAYMENT out of "new"', async () => {
    const a = await createTenant('tabs')
    const mk = (status: OrderStatus, extra: Partial<Parameters<typeof createOrderRow>[1]> = {}) =>
      createOrderRow(a.store, { status, ...extra })
    const awaiting = await mk('AWAITING_PAYMENT', { paymentMethod: 'BANK_QR', paymentStatus: 'PENDING' })
    const fresh = await mk('NEW')
    const preparing = await mk('PREPARING')
    const ready = await mk('READY')
    const delivering = await mk('DELIVERING', { fulfillmentType: 'DELIVERY' })
    const done = await mk('COMPLETED', { paymentStatus: 'PAID' })
    const cancelled = await mk('CANCELLED')
    const ctx = ctxOf(a)

    const ids = async (tab: BoardTab) => (await listBoard(getDb(), ctx, { tab })).orders.map(o => o.id).sort()
    expect(await ids('new')).toEqual([fresh.id])
    expect(await ids('doing')).toEqual([preparing.id])
    expect(await ids('ready')).toEqual([ready.id, delivering.id].sort())
    expect(await ids('other')).toEqual([done.id, cancelled.id].sort())
    expect(await ids('awaiting_payment')).toEqual([awaiting.id])
  })

  it('returns counts and newOrderIds without AWAITING_PAYMENT', async () => {
    const a = await createTenant('counts')
    await createOrderRow(a.store, { status: 'AWAITING_PAYMENT', paymentMethod: 'BANK_QR', paymentStatus: 'PENDING' })
    const n1 = await createOrderRow(a.store, { status: 'NEW' })
    const n2 = await createOrderRow(a.store, { status: 'NEW' })
    const p1 = await createOrderRow(a.store, { status: 'PREPARING' })
    await createOrderRow(a.store, { status: 'READY' })
    await createOrderRow(a.store, { status: 'DELIVERING', fulfillmentType: 'DELIVERY' })
    await createOrderRow(a.store, { status: 'COMPLETED' })

    const board = await listBoard(getDb(), ctxOf(a), { tab: 'doing' })
    expect(board.counts).toEqual({ new: 2, doing: 1, ready: 2, awaiting_payment: 1, other: 0 })
    expect(board.newOrderIds.sort()).toEqual([n1.id, n2.id].sort())
    // Whatever tab is open, the in-progress ids come along (auto-printing cup labels watches them).
    expect(board.preparingOrderIds).toEqual([p1.id])
    expect((await listBoard(getDb(), ctxOf(a), { tab: 'new' })).preparingOrderIds).toEqual([p1.id])
    expect(Date.parse(board.serverTime)).not.toBeNaN()
  })

  it('lists ready and out-for-delivery ids too, so labels still print for an order that skipped "Đang làm"', async () => {
    const a = await createTenant('ready-ids')
    const r1 = await createOrderRow(a.store, { status: 'READY', createdAt: new Date(Date.now() - 2 * 60_000) })
    const d1 = await createOrderRow(a.store, { status: 'DELIVERING', fulfillmentType: 'DELIVERY', createdAt: new Date(Date.now() - 60_000) })
    await createOrderRow(a.store, { status: 'COMPLETED' })
    await createOrderRow(a.store, { status: 'PREPARING' })
    const board = await listBoard(getDb(), ctxOf(a), { tab: 'new' })
    expect(board.readyOrderIds).toEqual([d1.id, r1.id])
  })

  it('puts an order that just became ready first, even when 100 newer orders sit ready and unclosed', async () => {
    const a = await createTenant('ready-recent')
    const older = await createOrderRow(a.store, { status: 'NEW', createdAt: new Date(Date.now() - 3 * 3_600_000) })
    for (let i = 0; i < 100; i++) await createOrderRow(a.store, { status: 'READY', createdAt: new Date(Date.now() - (120 - i) * 60_000) })
    await changeOrderStatus(getDb(), ctxOf(a), { orderId: older.id, expectedStatus: 'NEW', nextStatus: 'READY' })
    const board = await listBoard(getDb(), ctxOf(a), { tab: 'new' })
    expect(board.readyOrderIds).toHaveLength(100)
    expect(board.readyOrderIds[0]).toBe(older.id)
    // 100+ orders one after another: ~30 s from a CI runner to Neon.
  }, 120_000)

  it('keeps id lists newest-first within 12 hours, so forgotten orders never crowd out a new one', async () => {
    const a = await createTenant('stale-ids')
    const stale = new Date(Date.now() - ACTIVE_ORDER_MAX_AGE_MS - 60_000)
    const forgotten = await createOrderRow(a.store, { status: 'PREPARING', createdAt: stale })
    await createOrderRow(a.store, { status: 'NEW', createdAt: stale })
    await createOrderRow(a.store, { status: 'READY', createdAt: stale })
    // 100 đơn đang làm trong 12 giờ qua, rồi một đơn mới hơn: đơn mới phải có mặt, đơn cũ nhất trong 12 giờ rơi ra.
    const recent: string[] = []
    for (let i = 0; i < 100; i++) recent.push((await createOrderRow(a.store, { status: 'PREPARING', createdAt: new Date(Date.now() - (200 - i) * 60_000) })).id)
    const newest = await createOrderRow(a.store, { status: 'PREPARING' })

    const board = await listBoard(getDb(), ctxOf(a), { tab: 'new' })
    expect(board.preparingOrderIds).toHaveLength(100)
    expect(board.preparingOrderIds[0]).toBe(newest.id)
    expect(board.preparingOrderIds).not.toContain(recent[0])
    expect(board.preparingOrderIds).not.toContain(forgotten.id)
    expect(board.newOrderIds).toEqual([])
    expect(board.readyOrderIds).toEqual([])
    // Bảng đơn vẫn hiện đơn bị bỏ quên để nhân viên dọn: cửa sổ 12 giờ chỉ áp cho danh sách id.
    expect(board.counts.doing).toBe(102)
  }, 120_000)

  it('orders active tabs oldest-first and "other" newest-first', async () => {
    const a = await createTenant('order')
    const old = await createOrderRow(a.store, { status: 'NEW', createdAt: new Date('2026-11-01T01:00:00Z') })
    const mid = await createOrderRow(a.store, { status: 'NEW', createdAt: new Date('2026-11-01T02:00:00Z') })
    const doneOld = await createOrderRow(a.store, { status: 'COMPLETED', createdAt: new Date('2026-11-01T01:00:00Z') })
    const doneNew = await createOrderRow(a.store, { status: 'COMPLETED', createdAt: new Date('2026-11-01T02:00:00Z') })
    expect((await listBoard(getDb(), ctxOf(a), { tab: 'new' })).orders.map(o => o.id)).toEqual([old.id, mid.id])
    expect((await listBoard(getDb(), ctxOf(a), { tab: 'other' })).orders.map(o => o.id)).toEqual([doneNew.id, doneOld.id])
  })

  it('pages "ready" newest-first on request, so the kitchen\'s "Xong" lane keeps an order that just finished', async () => {
    const a = await createTenant('newest')
    const rows = []
    for (let i = 0; i < 4; i++) {
      rows.push(await createOrderRow(a.store, { status: i % 2 ? 'DELIVERING' : 'READY', createdAt: new Date(Date.UTC(2026, 10, 1, 1 + i)) }))
    }
    const ids = rows.map(row => row.id)
    expect((await listBoard(getDb(), ctxOf(a), { tab: 'ready', limit: 2 })).orders.map(o => o.id)).toEqual(ids.slice(0, 2))
    const first = await listBoard(getDb(), ctxOf(a), { tab: 'ready', limit: 2, sort: 'newest' })
    expect(first.orders.map(o => o.id)).toEqual([ids[3], ids[2]])
    const second = await listBoard(getDb(), ctxOf(a), { tab: 'ready', limit: 2, sort: 'newest', cursor: first.nextCursor! })
    expect(second.orders.map(o => o.id)).toEqual([ids[1], ids[0]])
    expect(second.nextCursor).toBeNull()
  })

  it('never returns another store\'s orders', async () => {
    const a = await createTenant('iso-a')
    const b = await createTenant('iso-b')
    await createOrderRow(b.store, { status: 'NEW' })
    await createOrderRow(b.store, { status: 'PREPARING' })
    const board = await listBoard(getDb(), ctxOf(a), { tab: 'new' })
    expect(board.orders).toEqual([])
    expect(board.counts.new).toBe(0)
    expect(board.newOrderIds).toEqual([])
    expect(board.preparingOrderIds).toEqual([])
  })
})

describe('listBoard card data', () => {
  it('includes items with option labels, table name and customer contact', async () => {
    const a = await createTenant('card')
    const order = await createOrderRow(a.store, { fulfillmentType: 'DINE_IN', tableLabel: 'Bàn 05', notes: 'Ít ngọt' })
    await createOrderItem(order, { nameSnapshot: 'Trà đào', optionsSnapshotJson: [{ groupId: randomUUID(), groupName: 'Đường', valueId: randomUUID(), valueName: '30%', priceDeltaVnd: 0 }], qty: 1, unitPriceVnd: 45_000, lineTotalVnd: 45_000 })
    await createOrderItem(order, { nameSnapshot: 'Cà phê sữa', optionsSnapshotJson: [], qty: 2, unitPriceVnd: 20_000, lineTotalVnd: 40_000 })

    const [card] = (await listBoard(getDb(), ctxOf(a), { tab: 'new' })).orders
    expect(card).toMatchObject({
      id: order.id,
      publicCode: order.publicCode,
      status: 'NEW',
      fulfillmentType: 'DINE_IN',
      tableName: 'Bàn 05',
      customerName: 'Lan',
      customerPhone: '0912345678',
      notes: 'Ít ngọt',
      totalVnd: 50_000,
      paymentStatus: 'UNPAID',
    })
    expect(card!.items.map(i => ({ name: i.name, qty: i.qty, options: i.options }))).toEqual(
      expect.arrayContaining([
        { name: 'Trà đào', qty: 1, options: ['30%'] },
        { name: 'Cà phê sữa', qty: 2, options: [] },
      ]),
    )
    expect(card!.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(JSON.stringify(card)).not.toMatch(/guestToken|idempotencyKey/i)
  })

  it('carries the delivery zone and ward snapshot', async () => {
    const a = await createTenant('ward')
    await createOrderRow(a.store, { fulfillmentType: 'DELIVERY', deliveryZoneName: 'Trung tâm', deliveryWardName: 'Phường Bến Thành', addressSnapshot: '12 Lê Lợi' })
    const [card] = (await listBoard(getDb(), ctxOf(a), { tab: 'new' })).orders
    expect(card).toMatchObject({ deliveryZoneName: 'Trung tâm', deliveryWardName: 'Phường Bến Thành', address: '12 Lê Lợi' })
  })
})

describe('listBoard pagination', () => {
  it('pages through 35 orders sharing one created_at without duplicates or gaps', async () => {
    const a = await createTenant('page')
    const sameInstant = new Date('2026-11-01T03:00:00.000Z')
    for (let i = 0; i < 35; i++) await createOrderRow(a.store, { status: 'NEW', createdAt: sameInstant })

    const seen: string[] = []
    let cursor: string | undefined
    for (let i = 0; i < 5; i++) {
      const page = await listBoard(getDb(), ctxOf(a), { tab: 'new', cursor })
      expect(page.orders.length).toBeLessThanOrEqual(30)
      seen.push(...page.orders.map(o => o.id))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(seen).toHaveLength(35)
    expect(new Set(seen).size).toBe(35)
    expect(seen).toEqual([...seen].sort())
  }, 120_000)

  it('keeps microsecond precision in the cursor (no repeated row between pages)', async () => {
    const a = await createTenant('micro')
    const rows = [await createOrderRow(a.store), await createOrderRow(a.store), await createOrderRow(a.store)]
    const stamps = ['2026-11-01 10:00:00.123456+00', '2026-11-01 10:00:00.123457+00', '2026-11-01 10:00:00.123458+00']
    for (const [i, row] of rows.entries()) {
      await getDb().execute(sql`update orders set created_at = ${stamps[i]!}::timestamptz where id = ${row.id}`)
    }
    const seen: string[] = []
    let cursor: string | undefined
    for (let i = 0; i < 4; i++) {
      const page = await listBoard(getDb(), ctxOf(a), { tab: 'new', cursor, limit: 1 })
      seen.push(...page.orders.map(o => o.id))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(seen).toEqual(rows.map(r => r.id))
  })

  it('rejects a malformed cursor with VALIDATION_FAILED', async () => {
    const a = await createTenant('badcursor')
    for (const cursor of ['not-base64-json', encodeCursor({ createdAt: 'yesterday', id: randomUUID() }), Buffer.from('{"t":1}').toString('base64url')]) {
      await expect(listBoard(getDb(), ctxOf(a), { tab: 'new', cursor })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    }
  })

  it('round-trips a cursor', () => {
    const cursor = { createdAt: '2026-11-01 10:00:00.123456+00', id: randomUUID() }
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor)
  })
})

describe('getOrderDetail', () => {
  it('returns the order, events in chronological order with actor names, and the payment', async () => {
    const a = await createTenant('detail')
    const staff = await addStaff(a.store)
    const order = await createOrderRow(a.store, { status: 'PREPARING', paymentStatus: 'PAID' })
    await createOrderItem(order)
    await createPaymentRow(order, { amountVnd: order.totalVnd, recordedBy: staff.userId, note: 'Tiền mặt' })
    const scope = { orgId: a.org.id, storeId: a.store.id }
    await insertOrderEvent(getDb(), scope, { orderId: order.id, actorUserId: a.owner.userId, eventType: 'STATUS_CHANGED', fromState: 'NEW', toState: 'PREPARING' })
    await insertOrderEvent(getDb(), scope, { orderId: order.id, actorUserId: staff.userId, eventType: 'PAYMENT_RECORDED', metadata: { method: 'CASH' } })

    const detail = await getOrderDetail(getDb(), ctxOf(a), order.id)
    expect(detail.order).toMatchObject({ id: order.id, status: 'PREPARING', items: [expect.objectContaining({ name: 'Trà sữa trân châu', options: ['50%'] })] })
    expect(detail.events.map(e => e.eventType)).toEqual(['STATUS_CHANGED', 'PAYMENT_RECORDED'])
    expect(detail.events[0]).toMatchObject({ fromState: 'NEW', toState: 'PREPARING' })
    expect(detail.events[1]!.actorName).toBeTruthy()
    expect(detail.payment).toMatchObject({ method: 'CASH', amountVnd: 50_000, note: 'Tiền mặt' })
  })

  it('returns payment null for an unpaid order', async () => {
    const a = await createTenant('nopay')
    const order = await createOrderRow(a.store)
    expect((await getOrderDetail(getDb(), ctxOf(a), order.id)).payment).toBeNull()
  })

  it('treats another store\'s order and a random id the same (NOT_FOUND)', async () => {
    const a = await createTenant('d-a')
    const b = await createTenant('d-b')
    const orderOfB = await createOrderRow(b.store)
    await expect(getOrderDetail(getDb(), ctxOf(a), orderOfB.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(getOrderDetail(getDb(), ctxOf(a), randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
