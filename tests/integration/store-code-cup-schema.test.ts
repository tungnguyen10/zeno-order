import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { getPgError } from '../../server/db/errors'
import { orderCupProgress, orderItems, orders, stores } from '../../server/db/schema'
import { insertRawOrder } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { createStore, createTenant } from '../support/fixtures'
import { createOrderItem } from '../support/order-fixtures'

// Migration 0013 (plan Giai đoạn 2, phần E1 + F1): mã cửa hàng, số đơn hai dạng, thứ tự dòng món, tiến độ từng ly.

type StoreRef = { id: string, orgId: string }

async function expectPgError(promise: Promise<unknown>, code: string, constraint: string) {
  const error = await promise.then(() => null, (e: unknown) => e)
  expect(error, 'expected the statement to fail').not.toBeNull()
  expect(getPgError(error)).toMatchObject({ code, constraint })
}

const setCode = (storeId: string, code: string | null) => getDb().update(stores).set({ code }).where(eq(stores.id, storeId))

/** Bỏ qua bộ đếm để kiểm tra ràng buộc của chính bảng orders với một số đơn cho trước. */
const orderWithNumber = (store: StoreRef, orderNumber: string, dailyNumber = 1) =>
  insertRawOrder(store, { orderNumber, orderDate: '2026-12-16', dailyNumber })

const cupRow = (order: { id: string, orgId: string, storeId: string }, itemId: string, cupNo: number) => ({
  orgId: order.orgId,
  storeId: order.storeId,
  orderId: order.id,
  cupNo,
  orderItemId: itemId,
})

beforeEach(async () => {
  await resetDb()
})

afterAll(async () => {
  await closeDb()
})

describe('stores.code', () => {
  it('is null by default, and many stores of one org may still have no code', async () => {
    const a = await createTenant('a')
    const second = await createStore(a.org.id, 'a2')
    expect(a.store.code).toBeNull()
    expect(second.code).toBeNull()
  })

  it('accepts 2–6 upper-case letters or digits starting with a letter', async () => {
    const a = await createTenant('a')
    for (const code of ['Q7', 'HN01', 'CN01', 'ABCDEF']) {
      await setCode(a.store.id, code)
      const [row] = await getDb().select({ code: stores.code }).from(stores).where(eq(stores.id, a.store.id))
      expect(row!.code).toBe(code)
    }
  })

  it.each(['q7', '7Q', 'Q', 'ABCDEFG', 'Q-7', 'Q 7', 'QĐ', ''])('rejects %j (23514)', async (code) => {
    const a = await createTenant('a')
    await expectPgError(setCode(a.store.id, code), '23514', 'stores_code_format_check')
  })

  it('is unique within an organization but reusable across organizations', async () => {
    const a = await createTenant('a')
    const b = await createTenant('b')
    const a2 = await createStore(a.org.id, 'a2')
    await setCode(a.store.id, 'Q7')
    await setCode(b.store.id, 'Q7')
    await expectPgError(setCode(a2.id, 'Q7'), '23505', 'stores_org_code_uq')
  })
})

describe('orders.order_number with and without a store code', () => {
  it.each(['261216-0001', 'Q7-261216-0001', 'HN01-261216-0042', 'ABCDEF-261216-10000'])('accepts %j', async (orderNumber) => {
    const a = await createTenant('a')
    const order = await orderWithNumber(a.store, orderNumber)
    expect(order.orderNumber).toBe(orderNumber)
  })

  it.each(['q7-261216-0001', 'Q-261216-0001', 'ABCDEFG-261216-0001', 'Q7261216-0001', 'Q7-261216-001', '7Q-261216-0001'])('rejects %j (23514)', async (orderNumber) => {
    const a = await createTenant('a')
    await expectPgError(orderWithNumber(a.store, orderNumber), '23514', 'orders_order_number_format_check')
  })

  it('keeps coded numbers unique across the stores of one organization', async () => {
    const a = await createTenant('a')
    const a2 = await createStore(a.org.id, 'a2')
    await orderWithNumber(a.store, 'Q7-261216-0001')
    await expectPgError(orderWithNumber(a2, 'Q7-261216-0001'), '23505', 'orders_org_order_number_uq')
  })

  it('lets two stores of one organization share a number without a code', async () => {
    const a = await createTenant('a')
    const a2 = await createStore(a.org.id, 'a2')
    await orderWithNumber(a.store, '261216-0001')
    const other = await orderWithNumber(a2, '261216-0001')
    expect(other.orderNumber).toBe('261216-0001')
  })

  it('lets two organizations share the same coded number', async () => {
    const a = await createTenant('a')
    const b = await createTenant('b')
    await orderWithNumber(a.store, 'Q7-261216-0001')
    const other = await orderWithNumber(b.store, 'Q7-261216-0001')
    expect(other.orderNumber).toBe('Q7-261216-0001')
  })
})

describe('order_items position', () => {
  it('is unique within an order but repeats across orders', async () => {
    const a = await createTenant('a')
    const first = await insertRawOrder(a.store)
    const second = await insertRawOrder(a.store)
    await createOrderItem(first, { position: 0 })
    await createOrderItem(second, { position: 0 })
    await expectPgError(createOrderItem(first, { position: 0 }), '23505', 'order_items_order_position_uq')
  })
})

describe('order_cup_progress', () => {
  it('stores a done cup with defaults and refuses the same cup twice', async () => {
    const a = await createTenant('a')
    const order = await insertRawOrder(a.store)
    const item = await createOrderItem(order, { qty: 2 })
    const [row] = await getDb().insert(orderCupProgress).values(cupRow(order, item.id, 1)).returning()
    expect(row).toMatchObject({ cupNo: 1, orderItemId: item.id, doneBy: null })
    expect(row!.doneAt).toBeInstanceOf(Date)
    await getDb().insert(orderCupProgress).values(cupRow(order, item.id, 2))
    await expectPgError(getDb().insert(orderCupProgress).values(cupRow(order, item.id, 1)), '23505', 'order_cup_progress_pk')
  })

  it('rejects cup numbers below 1 (23514)', async () => {
    const a = await createTenant('a')
    const order = await insertRawOrder(a.store)
    const item = await createOrderItem(order)
    await expectPgError(getDb().insert(orderCupProgress).values(cupRow(order, item.id, 0)), '23514', 'order_cup_progress_cup_no_check')
  })

  it('rejects an order or an item from another store (composite FK)', async () => {
    const a = await createTenant('a')
    const b = await createTenant('b')
    const orderA = await insertRawOrder(a.store)
    const itemA = await createOrderItem(orderA)
    const orderB = await insertRawOrder(b.store)
    const itemB = await createOrderItem(orderB)
    await expectPgError(
      getDb().insert(orderCupProgress).values({ ...cupRow(orderA, itemB.id, 1), orgId: b.org.id, storeId: b.store.id }),
      '23503',
      'order_cup_progress_order_fk',
    )
    await expectPgError(getDb().insert(orderCupProgress).values(cupRow(orderA, itemB.id, 1)), '23503', 'order_cup_progress_item_fk')
    await expectPgError(
      getDb().insert(orderCupProgress).values({ ...cupRow(orderA, itemA.id, 1), orgId: b.org.id }),
      '23503',
      'order_cup_progress_store_fk',
    )
  })

  it('goes away with its order', async () => {
    const a = await createTenant('a')
    const order = await insertRawOrder(a.store)
    const item = await createOrderItem(order)
    await getDb().insert(orderCupProgress).values(cupRow(order, item.id, 1))
    await getDb().delete(orders).where(eq(orders.id, order.id))
    expect(await getDb().select().from(orderCupProgress)).toEqual([])
    expect(await getDb().select().from(orderItems)).toEqual([])
  })
})
