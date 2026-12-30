import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { getDb } from '../../server/db/client'
import { orders, storeDailyCounters, stores } from '../../server/db/schema'
import { allocateOrderNumber } from '../../server/services/ordering/daily-number'
import { formatOrderNumber } from '../../shared/order-number'
import type { CheckoutBody } from '../../shared/schemas/checkout'
import { createOptionGroup, createProduct, createTable, createZone } from './fixtures'

type StoreRef = { id: string, orgId: string }
type BodyItem = CheckoutBody['items'][number]

export const TEA_PRICE = 35_000
export const BREAD_PRICE = 20_000

export async function seedMenu(store: StoreRef) {
  const tea = await createProduct(store, { name: 'Trà sữa trân châu', basePriceVnd: TEA_PRICE, position: 0 })
  const size = await createOptionGroup(store, tea, {
    name: 'Size',
    required: true,
    values: [{ name: 'M' }, { name: 'L', priceDeltaVnd: 7_000 }],
  })
  const topping = await createOptionGroup(store, tea, {
    name: 'Topping',
    required: false,
    minSelect: 0,
    maxSelect: 2,
    position: 1,
    values: [{ name: 'Trân châu', priceDeltaVnd: 5_000 }, { name: 'Thạch', priceDeltaVnd: 5_000 }],
  })
  const bread = await createProduct(store, { name: 'Bánh mì que', basePriceVnd: BREAD_PRICE, position: 1 })
  const zone = await createZone(store, { name: 'Quận 1', feeVnd: 15_000 })
  const { table, token } = await createTable(store, '05')
  const value = (values: { id: string, name: string }[], name: string) => values.find(v => v.name === name)!

  return {
    tea: {
      id: tea.id,
      name: tea.name,
      basePriceVnd: TEA_PRICE,
      size: { groupId: size.group.id, m: value(size.values, 'M'), l: value(size.values, 'L') },
      topping: { groupId: topping.group.id, pearl: value(topping.values, 'Trân châu'), jelly: value(topping.values, 'Thạch') },
    },
    bread: { id: bread.id, name: bread.name, basePriceVnd: BREAD_PRICE },
    zone: { id: zone.id, name: zone.name, feeVnd: 15_000 },
    table: { id: table.id, token, displayName: table.displayName },
  }
}

export type SeededMenu = Awaited<ReturnType<typeof seedMenu>>

export async function openStore(storeId: string, patch: Partial<typeof stores.$inferInsert> = {}) {
  await getDb().update(stores).set({ isAcceptingOrders: true, ...patch }).where(eq(stores.id, storeId))
}

export const teaItem = (menu: SeededMenu, over: Partial<BodyItem> = {}): BodyItem => ({
  productId: menu.tea.id,
  quantity: 2,
  optionValueIds: [menu.tea.size.m.id],
  expectedUnitPriceVnd: TEA_PRICE,
  ...over,
})

export const breadItem = (menu: SeededMenu, over: Partial<BodyItem> = {}): BodyItem => ({
  productId: menu.bread.id,
  quantity: 1,
  optionValueIds: [],
  expectedUnitPriceVnd: BREAD_PRICE,
  ...over,
})

export function pickupBody(menu: SeededMenu, over: Partial<CheckoutBody> = {}): CheckoutBody {
  return {
    idempotencyKey: randomUUID(),
    fulfillmentType: 'PICKUP',
    customer: { name: 'Lan', phone: '0912345678' },
    items: [teaItem(menu)],
    expectedTotalVnd: 2 * TEA_PRICE,
    paymentMethod: 'PAY_ON_RECEIPT',
    ...over,
  }
}

export function dineInBody(menu: SeededMenu, over: Partial<CheckoutBody> = {}): CheckoutBody {
  return pickupBody(menu, { fulfillmentType: 'DINE_IN', tableToken: menu.table.token, customer: {}, ...over })
}

export function deliveryBody(menu: SeededMenu, over: Partial<CheckoutBody> = {}): CheckoutBody {
  return pickupBody(menu, {
    fulfillmentType: 'DELIVERY',
    deliveryZoneId: menu.zone.id,
    customer: { name: 'Lan', phone: '0912345678', address: '12 Lê Lợi, Quận 1' },
    expectedTotalVnd: 2 * TEA_PRICE + menu.zone.feeVnd,
    ...over,
  })
}

/** Raw insert that bypasses createOrder; defaults satisfy every constraint. */
type OrderInsert = typeof orders.$inferInsert
type OrderNumber = Pick<OrderInsert, 'orderDate' | 'dailyNumber' | 'orderNumber'>

function rawOrderValues(store: StoreRef, number: OrderNumber, over: Partial<OrderInsert>): OrderInsert {
  return {
    orgId: store.orgId,
    storeId: store.id,
    publicCode: randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase(),
    orderDate: number.orderDate,
    dailyNumber: number.dailyNumber,
    orderNumber: number.orderNumber,
    guestTokenHash: randomUUID(),
    guestTokenEncrypted: 'v1.x.y.z',
    fulfillmentType: 'PICKUP',
    customerName: 'Lan',
    customerPhone: '0912345678',
    subtotalVnd: 50_000,
    deliveryFeeVnd: 0,
    totalVnd: 50_000,
    status: 'NEW',
    paymentMethod: 'PAY_ON_RECEIPT',
    paymentStatus: 'UNPAID',
    idempotencyKey: randomUUID(),
    ...over,
  }
}

export async function insertRawOrder(store: StoreRef, over: Partial<OrderInsert> = {}) {
  // Số đơn lấy từ bộ đếm thật của cửa hàng (như createOrder). Test tự truyền `orderNumber` (kèm ngày + số) thì bỏ qua bộ
  // đếm, ví dụ để kiểm tra ràng buộc của chính bảng orders mà không bị FK của bộ đếm chặn trước.
  const number = over.orderNumber && over.orderDate && over.dailyNumber
    ? { orderDate: over.orderDate, dailyNumber: over.dailyNumber, orderNumber: over.orderNumber }
    : await getDb().transaction(tx => allocateOrderNumber(tx, { orgId: store.orgId, storeId: store.id }))
  const [row] = await getDb().insert(orders).values(rawOrderValues(store, number, over)).returning()
  return row!
}

/**
 * Như `insertRawOrder` cho nhiều đơn một lúc: một giao dịch lấy cả dải số từ bộ đếm, rồi một câu INSERT.
 * Dùng khi test cần hàng trăm đơn: tạo từng đơn mất khoảng 1 giây từ máy CI tới Neon, 100 đơn chạm giới hạn 120 giây của test.
 * Bộ đếm tăng đúng như khi gọi `allocateOrderNumber` N lần (cùng ngày giờ VN, cùng định dạng số đơn).
 * Trả về theo đúng thứ tự `list`. Không dùng được với `orderNumber` tự truyền.
 */
export async function insertRawOrders(store: StoreRef, list: Partial<OrderInsert>[]) {
  if (list.length === 0) return []
  const count = list.length
  const numbers = await getDb().transaction(async (tx) => {
    const [owner] = await tx.select({ code: stores.code }).from(stores)
      .where(eq(stores.id, store.id)).for('key share')
    if (!owner) throw new Error('Could not allocate order numbers: store not found')
    const [counter] = await tx.insert(storeDailyCounters)
      .values({ orgId: store.orgId, storeId: store.id, orderDate: sql`(now() at time zone 'Asia/Ho_Chi_Minh')::date`, lastNumber: count })
      .onConflictDoUpdate({
        target: [storeDailyCounters.storeId, storeDailyCounters.orderDate],
        set: { lastNumber: sql`${storeDailyCounters.lastNumber} + ${count}` },
      })
      .returning({ orderDate: storeDailyCounters.orderDate, lastNumber: storeDailyCounters.lastNumber })
    if (!counter) throw new Error('Could not allocate order numbers')
    const first = counter.lastNumber - count + 1
    return list.map((_, i) => ({
      orderDate: counter.orderDate,
      dailyNumber: first + i,
      orderNumber: formatOrderNumber(owner.code, counter.orderDate, first + i),
    }))
  })
  const rows = await getDb().insert(orders).values(list.map((over, i) => rawOrderValues(store, numbers[i]!, over))).returning()
  // RETURNING không hứa giữ thứ tự VALUES; số đơn tăng theo vị trí trong `list` nên sắp lại theo số.
  return rows.sort((a, b) => a.dailyNumber - b.dailyNumber)
}

/** localStorage payload (`zeno:cart:<slug>`) for e2e: two Size-M teas, nothing else filled in. */
export function seedCartJson(menu: SeededMenu, quantity = 2): string {
  return JSON.stringify({
    version: 1,
    lines: [{
      lineId: randomUUID(),
      productId: menu.tea.id,
      name: menu.tea.name,
      optionValueIds: [menu.tea.size.m.id],
      optionLabels: ['M'],
      unitPriceVnd: TEA_PRICE,
      quantity,
      note: '',
      stale: null,
      currentUnitPriceVnd: null,
    }],
    pendingIdempotencyKey: null,
    pendingFingerprint: null,
    fulfillmentType: null,
    customer: { name: '', phone: '', address: '' },
    deliveryZoneId: null,
    note: '',
  })
}
