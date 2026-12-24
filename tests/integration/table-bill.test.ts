import { and, eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orderPayments, orders } from '../../server/db/schema'
import { collectTableBill, getTableBill } from '../../server/services/ordering/table-bill'
import { createTableRequest, listOpenTableRequests } from '../../server/services/ordering/table-requests'
import { AppError } from '../../server/utils/errors'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { resetDb } from '../support/db'
import { addStaff, createTable, createTenant } from '../support/fixtures'
import { createOrderItem, createOrderRow } from '../support/order-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant
let staff: { userId: string }

const ctxOf = (t: Tenant = tenant, userId = staff.userId): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'STAFF', userId })

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error).toBeInstanceOf(AppError)
  return error as AppError
}

async function seatedTable(name = 'Bàn 05') {
  const { table } = await createTable(tenant.store, `T${Math.floor(Math.random() * 1e6)}`, { displayName: name })
  const order = (over: Parameters<typeof createOrderRow>[1] = {}) => createOrderRow(tenant.store, {
    fulfillmentType: 'DINE_IN', tableId: table.id, tableLabel: table.displayName, customerName: null, customerPhone: null, ...over,
  })
  return { table, order }
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('bill')
  staff = await addStaff(tenant.store)
})
afterAll(closeDb)

describe('collect cash for a whole table', () => {
  it('lists every unpaid cash order of the table, oldest first, and nothing else', async () => {
    const { order } = await seatedTable()
    const first = await order({ totalVnd: 60_000, status: 'COMPLETED', createdAt: new Date(Date.now() - 40 * 60_000) })
    await createOrderItem({ orgId: first.orgId, storeId: first.storeId, id: first.id }, { nameSnapshot: 'Trà đào', qty: 2, unitPriceVnd: 30_000, optionsSnapshotJson: [] })
    const second = await order({ totalVnd: 35_000, status: 'PREPARING' })
    // Not on the bill: paid, cancelled, bank transfer, too old, another table, takeaway.
    await order({ paymentStatus: 'PAID' })
    await order({ status: 'CANCELLED' })
    await order({ paymentMethod: 'BANK_QR', paymentStatus: 'PENDING', status: 'AWAITING_PAYMENT' })
    await order({ createdAt: new Date(Date.now() - 13 * 3_600_000) })
    await (await seatedTable('Bàn 09')).order()
    await createOrderRow(tenant.store, { fulfillmentType: 'PICKUP' })

    const bill = await getTableBill(getDb(), ctxOf(), second.id)
    expect(bill.tableName).toBe('Bàn 05')
    expect(bill.orders.map(o => o.id)).toEqual([first.id, second.id])
    expect(bill.orders[0]!.items).toEqual([{ name: 'Trà đào', qty: 2, options: [] }])
    expect(bill.totalVnd).toBe(95_000)
  })

  it('records one cash payment per order, closes the bill request, and the table is then clear', async () => {
    const { order } = await seatedTable()
    const token = generateToken()
    const a = await order({ totalVnd: 60_000, guestTokenHash: hashToken(token) })
    const b = await order({ totalVnd: 35_000 })
    await createTableRequest(getDb(), token, { kind: 'BILL' })
    await createTableRequest(getDb(), token, { kind: 'CALL_STAFF' })

    const result = await collectTableBill(getDb(), ctxOf(), b.id, { orderIds: [a.id, b.id], expectedTotalVnd: 95_000 })
    expect(result).toEqual({ paidCount: 2, totalVnd: 95_000 })

    const paid = await getDb().select().from(orders).where(eq(orders.tableId, a.tableId!))
    expect(paid.map(o => o.paymentStatus)).toEqual(['PAID', 'PAID'])
    const payments = await getDb().select().from(orderPayments)
    expect(payments.map(p => [p.orderId, p.method, p.amountVnd, p.recordedBy]).sort()).toEqual([[a.id, 'CASH', 60_000, staff.userId], [b.id, 'CASH', 35_000, staff.userId]].sort())
    expect(payments[0]!.note).toBe('Thu cả bàn Bàn 05 (2 đơn)')
    const recorded = await getDb().select().from(orderEvents).where(eq(orderEvents.eventType, 'PAYMENT_RECORDED'))
    expect(recorded).toHaveLength(2)
    // The bill request is closed; calling staff stays open (it is a different need).
    expect((await listOpenTableRequests(getDb(), { orgId: tenant.org.id, storeId: tenant.store.id })).map(r => r.kind)).toEqual(['CALL_STAFF'])
    expect((await getTableBill(getDb(), ctxOf(), a.id)).orders).toEqual([])
  })

  it('collects nothing when the bill changed since staff opened it', async () => {
    const { order } = await seatedTable()
    const a = await order({ totalVnd: 60_000 })
    const late = await order({ totalVnd: 20_000 })
    // A new order arrived after the sheet was opened.
    const error = await appError(collectTableBill(getDb(), ctxOf(), a.id, { orderIds: [a.id], expectedTotalVnd: 60_000 }))
    expect(error.code).toBe('STATUS_CONFLICT')
    // Wrong total, duplicate ids, foreign ids.
    expect((await appError(collectTableBill(getDb(), ctxOf(), a.id, { orderIds: [a.id, late.id], expectedTotalVnd: 70_000 }))).code).toBe('STATUS_CONFLICT')
    expect((await appError(collectTableBill(getDb(), ctxOf(), a.id, { orderIds: [a.id, a.id], expectedTotalVnd: 80_000 }))).code).toBe('STATUS_CONFLICT')
    expect(await getDb().select().from(orderPayments)).toEqual([])
    expect((await getDb().select().from(orders).where(and(eq(orders.id, a.id), eq(orders.paymentStatus, 'UNPAID'))))).toHaveLength(1)
  })

  it('two devices collecting at once record the money only once', async () => {
    const { order } = await seatedTable()
    const a = await order({ totalVnd: 60_000 })
    const b = await order({ totalVnd: 35_000 })
    const input = { orderIds: [a.id, b.id], expectedTotalVnd: 95_000 }
    const results = await Promise.allSettled([collectTableBill(getDb(), ctxOf(), a.id, input), collectTableBill(getDb(), ctxOf(), b.id, input)])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(await getDb().select().from(orderPayments)).toHaveLength(2)
  })

  it('refuses takeaway orders and orders of another store', async () => {
    const takeaway = await createOrderRow(tenant.store, { fulfillmentType: 'PICKUP' })
    expect((await appError(getTableBill(getDb(), ctxOf(), takeaway.id))).code).toBe('VALIDATION_FAILED')
    const other = await createTenant('other')
    const { order } = await seatedTable()
    const mine = await order()
    expect((await appError(getTableBill(getDb(), ctxOf(other, other.owner.userId), mine.id))).code).toBe('NOT_FOUND')
    expect((await appError(collectTableBill(getDb(), ctxOf(other, other.owner.userId), mine.id, { orderIds: [mine.id], expectedTotalVnd: 50_000 }))).code).toBe('NOT_FOUND')
  })
})
