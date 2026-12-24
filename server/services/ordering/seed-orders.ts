import { createHash } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { FulfillmentType, OrderStatus } from '#shared/enums'
import { customerNameSearch, expandCups } from '#shared/order-number'
import { normalizeVnPhone } from '#shared/phone'
import { orderTotals, priceLine } from '#shared/pricing'
import type { OrderItemOptionSnapshot } from '#shared/types/order'
import { addDays, toVnDate, vnDayRange } from '#shared/vn-date'
import type { DbOrTx, Tx } from '../../db/client'
import {
  categories, customers, orderCupProgress, orderEvents, orderItems, orderPayments, orders, productOptionGroups,
  organizationMembers, productOptionValues, products, stores,
} from '../../db/schema'
import { encryptSecret } from '../../utils/crypto'
import { AppError } from '../../utils/errors'
import { generateToken, hashToken } from '../../utils/tokens'
import { seedCatalog } from '../catalog/seed'
import { upsertCustomerForOrder } from '../customers/upsert-customer'
import { MAX_PUBLIC_CODE_ATTEMPTS } from './constants'
import { allocateOrderNumber } from './daily-number'
import { generatePublicCode } from './public-code'

/**
 * Bộ đơn mẫu (Giai đoạn 2, phần G) để dev/test có đơn và khách thật sự tìm được theo tên, SĐT và số đơn. Mọi giá trị
 * đã chuẩn hóa đều đi qua đúng hàm của luồng đặt đơn: `allocateOrderNumber`, `upsertCustomerForOrder`,
 * `customerNameSearch`, `normalizeVnPhone`. Giờ mở cửa, giới hạn tần suất và giới hạn đơn đang mở của `createOrder` được
 * bỏ qua vì đây không phải khách đặt. SĐT mẫu chỉ dùng dải giả `090000xxxx`.
 */

type Day = -2 | -1 | 0
type Final = Exclude<OrderStatus, 'AWAITING_PAYMENT'>
interface SampleLine { product: 'coffee' | 'tea', size?: 'M' | 'L', qty: number, note?: string }
interface SampleOrder {
  day: Day
  /** Ngày trước: giờ Việt Nam `HH:mm`. Hôm nay: số phút trước lúc chạy seed (co lại nếu mới qua nửa đêm). */
  at: string | number
  type: FulfillmentType
  name?: string
  /** Cách khách gõ SĐT; được chuẩn hóa như checkout. */
  phone?: string
  table?: string
  status: Final
  cancel?: 'STAFF' | 'GUEST_EDIT'
  /** Ly đã tick (đơn đang làm). */
  doneCups?: number[]
  note?: string
  lines: SampleLine[]
}

const DELIVERY = { zoneName: 'Khu vực mẫu', feeVnd: 15000, address: 'Số 1 Đường Mẫu, Phường Mẫu' }

/**
 * Khoảng 15 đơn, 6 khách, trải qua 3 ngày. Tên khó: dấu đầy đủ, `Đ`, Unicode tổ hợp (NFD), chữ hoa, thừa khoảng trắng,
 * không tên. Một SĐT gõ ba kiểu ra cùng một khách; một khách quay lại với tên mới. Mỗi ngày đều có số gọi `0001`.
 */
export const SAMPLE_ORDERS: readonly SampleOrder[] = [
  { day: -2, at: '08:05', type: 'PICKUP', name: 'Nguyễn Văn Hùng', phone: '0900001234', status: 'COMPLETED', lines: [{ product: 'coffee', qty: 1 }] },
  { day: -2, at: '09:20', type: 'DELIVERY', name: 'Trần Thị Đào', phone: '0900002345', status: 'COMPLETED', note: 'Gọi trước khi giao', lines: [{ product: 'tea', size: 'L', qty: 2, note: 'Ít đá' }] },
  { day: -2, at: '12:10', type: 'DINE_IN', table: 'Bàn 2', status: 'COMPLETED', lines: [{ product: 'coffee', qty: 2 }, { product: 'tea', size: 'M', qty: 1 }] },
  { day: -2, at: '15:30', type: 'PICKUP', name: 'Võ Hoàng Yến', phone: '0900005678', status: 'CANCELLED', cancel: 'STAFF', lines: [{ product: 'tea', size: 'M', qty: 1 }] },
  { day: -1, at: '07:45', type: 'DINE_IN', name: 'Nguyễn Văn Hùng', phone: '+84 900 001 234', table: 'Bàn 5', status: 'COMPLETED', lines: [{ product: 'coffee', qty: 1 }] },
  { day: -1, at: '10:00', type: 'PICKUP', name: 'LÊ MINH ANH', phone: '0900003456', status: 'COMPLETED', lines: [{ product: 'tea', size: 'L', qty: 1 }] },
  { day: -1, at: '11:15', type: 'DELIVERY', name: '  Phạm   Thu  ', phone: '0900004567', status: 'CANCELLED', cancel: 'GUEST_EDIT', lines: [{ product: 'coffee', qty: 1 }] },
  { day: -1, at: '11:25', type: 'DELIVERY', name: '  Phạm   Thu  ', phone: '0900004567', status: 'COMPLETED', lines: [{ product: 'coffee', qty: 2 }] },
  { day: -1, at: '16:40', type: 'PICKUP', name: 'Đặng Quốc Bảo', phone: '0900006789', status: 'COMPLETED', lines: [{ product: 'tea', size: 'M', qty: 1 }] },
  { day: 0, at: 55, type: 'PICKUP', name: 'Nguyễn Văn Hùng', phone: '84900001234', status: 'READY', lines: [{ product: 'coffee', qty: 1 }, { product: 'tea', size: 'M', qty: 1 }] },
  { day: 0, at: 45, type: 'DELIVERY', name: 'Đặng Quốc Bảo', phone: '0900006789', status: 'DELIVERING', lines: [{ product: 'tea', size: 'L', qty: 2 }] },
  { day: 0, at: 25, type: 'DINE_IN', name: 'Trần Thị Đào'.normalize('NFD'), phone: '0900002345', table: 'Bàn 3', status: 'PREPARING', doneCups: [1, 3], lines: [{ product: 'tea', size: 'L', qty: 2, note: 'Ít đường' }, { product: 'coffee', qty: 1 }] },
  { day: 0, at: 15, type: 'PICKUP', name: 'Yến Võ', phone: '0900005678', status: 'PREPARING', lines: [{ product: 'coffee', qty: 1 }] },
  { day: 0, at: 6, type: 'DELIVERY', name: 'LÊ MINH ANH', phone: '0900003456', status: 'NEW', lines: [{ product: 'tea', size: 'M', qty: 3 }] },
  { day: 0, at: 2, type: 'DINE_IN', table: 'Bàn 1', status: 'NEW', lines: [{ product: 'coffee', qty: 1 }] },
]

/**
 * Khóa idempotency cố định của đơn mẫu thứ `n` (`seed-order-01`…), ở dạng UUID vì cột là `uuid`. Có khóa của đơn đầu
 * tiên nghĩa là bộ mẫu đã có, vì cả bộ được ghi trong một transaction.
 */
export function seedOrderKey(n: number): string {
  const hex = createHash('sha256').update(`zeno:seed-order-${String(n).padStart(2, '0')}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export interface SeedSampleOrdersDeps {
  /** Test seam: chạy trong transaction sau khi mọi dòng đã ghi. */
  beforeCommit?: (tx: Tx) => Promise<void>
}

export async function seedSampleOrders(
  db: DbOrTx,
  storeId: string,
  options: { now?: Date } = {},
  deps: SeedSampleOrdersDeps = {},
): Promise<{ created: boolean, orders: number }> {
  const now = options.now ?? new Date()
  return db.transaction(async (tx) => {
    // Hai lần chạy cùng lúc xếp hàng ở đây; lần sau thấy khóa của đơn đầu tiên và không ghi gì.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`seed-orders:${storeId}`}))`)
    const [store] = await tx.select({ id: stores.id, orgId: stores.orgId }).from(stores).where(eq(stores.id, storeId)).limit(1)
    if (!store) throw new AppError('NOT_FOUND', 'Không tìm thấy cửa hàng')
    const scope = { orgId: store.orgId, storeId: store.id }

    const [existing] = await tx.select({ id: orders.id }).from(orders)
      .where(and(eq(orders.storeId, store.id), eq(orders.idempotencyKey, seedOrderKey(1))))
      .limit(1)
    if (existing) return { created: false, orders: 0 }

    await seedCatalog(tx, store.id)
    const menu = await loadSampleMenu(tx, scope)
    // Các bước và tiền mặt được ghi như do chủ quán bấm; không có chủ quán thì để trống người làm.
    const [owner] = await tx.select({ userId: organizationMembers.userId }).from(organizationMembers)
      .where(and(eq(organizationMembers.orgId, store.orgId), eq(organizationMembers.role, 'OWNER'), eq(organizationMembers.status, 'ACTIVE')))
      .limit(1)
    const actor = owner?.userId ?? null

    for (const [index, sample] of SAMPLE_ORDERS.entries()) {
      await insertSampleOrder(tx, scope, { sample, key: seedOrderKey(index + 1), createdAt: createdAtOf(sample, now), now, menu, actor })
    }
    await deps.beforeCommit?.(tx)
    return { created: true, orders: SAMPLE_ORDERS.length }
  })
}

/** Ngày trước: giờ cố định. Hôm nay: `at` phút trước `now`, co lại theo tỉ lệ khi từ nửa đêm đến `now` chưa đủ 1 giờ. */
function createdAtOf(sample: SampleOrder, now: Date): Date {
  const today = toVnDate(now)
  if (typeof sample.at === 'string') return new Date(`${addDays(today, sample.day)}T${sample.at}:00+07:00`)
  const sinceMidnight = now.getTime() - vnDayRange(today).from.getTime()
  const scale = Math.min(1, sinceMidnight / (60 * 60_000))
  return new Date(now.getTime() - sample.at * 60_000 * scale)
}

interface SampleMenu {
  coffee: { id: string, name: string, basePriceVnd: number }
  tea: { id: string, name: string, basePriceVnd: number }
  sizes: Record<'M' | 'L', OrderItemOptionSnapshot>
}

async function loadSampleMenu(tx: Tx, scope: { orgId: string, storeId: string }): Promise<SampleMenu> {
  const rows = await tx.select({ id: products.id, name: products.name, basePriceVnd: products.basePriceVnd })
    .from(products)
    .innerJoin(categories, and(eq(categories.storeId, products.storeId), eq(categories.id, products.categoryId)))
    .where(and(eq(products.orgId, scope.orgId), eq(products.storeId, scope.storeId), eq(categories.name, 'Menu mẫu ZENO')))
  const coffee = rows.find(row => row.name === 'Cà phê sữa')
  const tea = rows.find(row => row.name === 'Trà sữa')
  if (!coffee || !tea) throw new AppError('NOT_FOUND', 'Menu mẫu thiếu món "Cà phê sữa" hoặc "Trà sữa"')

  const values = await tx.select({
    groupId: productOptionGroups.id,
    groupName: productOptionGroups.name,
    valueId: productOptionValues.id,
    valueName: productOptionValues.name,
    priceDeltaVnd: productOptionValues.priceDeltaVnd,
  })
    .from(productOptionValues)
    .innerJoin(productOptionGroups, and(eq(productOptionGroups.storeId, productOptionValues.storeId), eq(productOptionGroups.id, productOptionValues.groupId)))
    .where(and(eq(productOptionGroups.storeId, scope.storeId), eq(productOptionGroups.productId, tea.id), eq(productOptionGroups.name, 'Size')))
  const size = (name: 'M' | 'L') => {
    const value = values.find(row => row.valueName === name)
    if (!value) throw new AppError('NOT_FOUND', `Menu mẫu thiếu size ${name}`)
    return value
  }
  return { coffee, tea, sizes: { M: size('M'), L: size('L') } }
}

/** `n` phút sau `at`, nhưng không quá `now`: đơn hôm nay tạo sát lúc chạy seed không có bước nào ở tương lai. */
const minutesAfter = (at: Date, n: number, now: Date) => new Date(Math.min(at.getTime() + n * 60_000, Math.max(now.getTime(), at.getTime())))

async function insertSampleOrder(
  tx: Tx,
  scope: { orgId: string, storeId: string },
  args: { sample: SampleOrder, key: string, createdAt: Date, now: Date, menu: SampleMenu, actor: string | null },
): Promise<void> {
  const { sample, createdAt, menu, actor } = args
  const lines = sample.lines.map((line) => {
    const product = menu[line.product]
    const options = line.size ? [menu.sizes[line.size]] : []
    const price = priceLine({ basePriceVnd: product.basePriceVnd, deltasVnd: options.map(option => option.priceDeltaVnd), quantity: line.qty })
    return { productId: product.id, name: product.name, options, qty: line.qty, note: line.note ?? null, ...price }
  })
  const deliveryFeeVnd = sample.type === 'DELIVERY' ? DELIVERY.feeVnd : 0
  const totals = orderTotals({ lineTotalsVnd: lines.map(line => line.lineTotalVnd), deliveryFeeVnd })

  // Như checkout: tên bỏ khoảng trắng hai đầu, SĐT chuẩn hóa về 0xxxxxxxxx.
  const name = sample.name?.trim() || null
  const phone = sample.phone ? normalizeVnPhone(sample.phone) : null
  if (sample.phone && !phone) throw new Error(`Invalid sample phone: ${sample.phone}`)

  const number = await allocateOrderNumber(tx, { ...scope, now: createdAt })
  const customerId = await upsertCustomerForOrder(tx, { orgId: scope.orgId, phone, name })
  if (customerId) {
    await tx.update(customers).set({ firstOrderAt: sql`least(${customers.firstOrderAt}, ${createdAt})` })
      .where(and(eq(customers.orgId, scope.orgId), eq(customers.id, customerId)))
  }

  // Các bước của đơn, theo đúng thứ tự luồng thật; mỗi bước cách nhau vài phút.
  const path: Final[] = sample.cancel
    ? ['NEW', 'CANCELLED']
    : {
        NEW: ['NEW'],
        PREPARING: ['NEW', 'PREPARING'],
        READY: ['NEW', 'PREPARING', 'READY'],
        DELIVERING: ['NEW', 'PREPARING', 'READY', 'DELIVERING'],
        COMPLETED: sample.type === 'DELIVERY' ? ['NEW', 'PREPARING', 'READY', 'DELIVERING', 'COMPLETED'] : ['NEW', 'PREPARING', 'READY', 'COMPLETED'],
        CANCELLED: ['NEW', 'CANCELLED'],
      }[sample.status] as Final[]
  const stepAt = (step: number) => minutesAfter(createdAt, [0, 3, 8, 12, 25][step]!, args.now)
  const finishedAt = stepAt(path.length - 1)
  const paid = sample.status === 'COMPLETED'

  const guestToken = generateToken()
  let order: { id: string } | undefined
  for (let attempt = 0; attempt < MAX_PUBLIC_CODE_ATTEMPTS && !order; attempt++) {
    [order] = await tx.insert(orders).values({
      ...scope,
      publicCode: generatePublicCode(),
      orderDate: number.orderDate,
      dailyNumber: number.dailyNumber,
      orderNumber: number.orderNumber,
      guestTokenHash: hashToken(guestToken),
      guestTokenEncrypted: encryptSecret(guestToken),
      fulfillmentType: sample.type,
      tableLabel: sample.table ?? null,
      customerName: name,
      customerPhone: phone,
      customerNameSearch: customerNameSearch(name),
      customerId,
      deliveryZoneName: sample.type === 'DELIVERY' ? DELIVERY.zoneName : null,
      addressSnapshot: sample.type === 'DELIVERY' ? DELIVERY.address : null,
      notes: sample.note ?? null,
      ...totals,
      status: sample.status,
      paymentMethod: 'PAY_ON_RECEIPT',
      paymentStatus: paid ? 'PAID' : 'UNPAID',
      idempotencyKey: args.key,
      createdAt,
      updatedAt: finishedAt,
    })
      .onConflictDoNothing({ target: [orders.storeId, orders.publicCode] })
      .returning({ id: orders.id })
  }
  if (!order) throw new Error(`Could not allocate a unique public code after ${MAX_PUBLIC_CODE_ATTEMPTS} attempts`)
  const orderId = order.id

  const items = await tx.insert(orderItems).values(lines.map((line, position) => ({
    ...scope,
    orderId,
    productId: line.productId,
    position,
    nameSnapshot: line.name,
    optionsSnapshotJson: line.options,
    qty: line.qty,
    unitPriceVnd: line.unitPriceVnd,
    lineTotalVnd: line.lineTotalVnd,
    note: line.note,
    createdAt,
  }))).returning({ id: orderItems.id, qty: orderItems.qty, position: orderItems.position })

  const events: (typeof orderEvents.$inferInsert)[] = [{
    ...scope,
    orderId,
    eventType: 'CREATED',
    toState: 'NEW',
    metadata: { paymentMethod: 'PAY_ON_RECEIPT', fulfillmentType: sample.type, itemCount: lines.length },
    createdAt,
  }]
  for (let step = 1; step < path.length; step++) {
    const from = path[step - 1]!
    const to = path[step]!
    const at = stepAt(step)
    if (to === 'CANCELLED') {
      const guest = sample.cancel === 'GUEST_EDIT'
      events.push({
        ...scope,
        orderId,
        actorUserId: guest ? null : actor,
        eventType: 'CANCELLED',
        fromState: from,
        toState: to,
        metadata: guest
          ? { by: 'GUEST', intent: 'EDIT', reason: 'Khách hủy để sửa đơn', paymentStatus: { from: 'UNPAID', to: 'UNPAID' } }
          : { reason: 'Hết nguyên liệu', paymentStatus: { from: 'UNPAID', to: 'UNPAID' } },
        createdAt: at,
      })
    }
    else {
      events.push({ ...scope, orderId, actorUserId: actor, eventType: 'STATUS_CHANGED', fromState: from, toState: to, createdAt: at })
    }
  }

  if (sample.doneCups?.length) {
    const cups = expandCups(items)
    const tickedAt = minutesAfter(createdAt, 6, args.now)
    for (const cupNo of sample.doneCups) {
      const cup = cups.find(candidate => candidate.cupNo === cupNo)
      if (!cup) throw new Error(`Sample order has no cup ${cupNo}`)
      await tx.insert(orderCupProgress).values({ ...scope, orderId, cupNo, orderItemId: cup.itemId, doneAt: tickedAt, doneBy: actor })
      events.push({ ...scope, orderId, actorUserId: actor, eventType: 'ITEM_DONE', metadata: { cupNo, itemId: cup.itemId }, createdAt: tickedAt })
    }
  }

  if (paid) {
    await tx.insert(orderPayments).values({ ...scope, orderId, method: 'CASH', amountVnd: totals.totalVnd, recordedBy: actor, recordedAt: finishedAt })
    events.push({
      ...scope,
      orderId,
      actorUserId: actor,
      eventType: 'PAYMENT_RECORDED',
      metadata: { method: 'CASH', amountVnd: totals.totalVnd, paymentStatus: { from: 'UNPAID', to: 'PAID' } },
      createdAt: finishedAt,
    })
  }
  await tx.insert(orderEvents).values(events)
}
