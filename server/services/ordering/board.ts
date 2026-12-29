import { z } from 'zod'
import type { OrderStatus } from '#shared/enums'
import { ALL_CUPS_DONE_STATUSES, cancelledByFromEvent, TAB_STATUSES, type BoardTab, type CancelledBy } from '#shared/order-flow'
import { escapeLike, formatOrderNumber, parseOrderQuery } from '#shared/order-number'
import { optionLabels } from '#shared/order-snapshot'
import type { BoardOrder, BoardOrderItem, BoardResponse, CustomerSummary, OrderDetailResponse, OrderSearchResponse } from '#shared/types/orders'
import type { KitchenDisplayOrder } from '#shared/types/displays'
import type { StoreContext } from '../../auth/guards'
import type { DbOrTx } from '../../db/client'
import { buildOrderFlags, FLAGGED_STATUSES } from '#shared/order-flags'
import { toVnDate, vnDayRange } from '#shared/vn-date'
import { countByStatus, countGuestCancelsByPhone, countOpenOrdersByTable, findBoardRow, findCustomerSummary, findPayment, listEvents, listItems, listLatestCancelEvents, listLatestReadyAt, listOrders, listRecentGuestCancels, listStatusIds, searchOrders, type OrderCursor, type OrderRow, type OrderScope, type OrderSearchFilter } from '../../repositories/orders'
import { listCupProgress } from '../../repositories/cup-progress'
import { AppError } from '../../utils/errors'
import { attachCups } from './cups'
import { activeOrderSince } from './constants'
import { listOpenTableRequests } from './table-requests'

const PAGE_SIZE = 30
const SEARCH_LIMIT = 30
/**
 * Số ID tối đa mỗi danh sách "đơn vừa vào trạng thái" (đơn mới, đang làm, đã xong), mới nhất trước và chỉ đơn trong
 * 12 giờ qua: trình duyệt so hai lần polling để báo đơn mới và tự in phiếu bếp/tem ly, dù đang mở tab nào.
 */
const STATUS_IDS_LIMIT = 100
/**
 * Đơn đã xong: đơn đi thẳng từ "Chờ làm" sang "Xong" (tick ly duy nhất, "Xong cả đơn") vẫn được tự in tem. Xếp theo lần
 * đổi gần nhất: quán tồn nhiều đơn xong chưa đóng thì đơn đặt từ trước mà vừa xong vẫn nằm trong danh sách.
 */
const READY_ID_STATUSES = ['READY', 'DELIVERING'] as const
const GUEST_CANCEL_WINDOW_MS = 10 * 60_000
const GUEST_CANCEL_LIMIT = 20
const PG_TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:?\d{2})?$/
const cursorTimestamp = z.string().regex(PG_TIMESTAMP).refine(value =>
  z.iso.date().safeParse(value.slice(0, 10)).success
  && z.iso.time().safeParse(value.slice(11).replace(/[+-].*$/, '')).success
  && Number.isFinite(Date.parse(value)),
)
const cursorSchema = z.object({ t: cursorTimestamp, id: z.uuid() })

export function encodeCursor(cursor: OrderCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.createdAt, id: cursor.id })).toString('base64url')
}

export function decodeCursor(raw: string): OrderCursor {
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')))
    return { createdAt: parsed.t, id: parsed.id }
  }
  catch {
    throw new AppError('VALIDATION_FAILED', 'Cursor không hợp lệ', { field: 'cursor' })
  }
}

type ItemRow = Awaited<ReturnType<typeof listItems>>[number]

type BaseItem = Omit<BoardOrderItem, 'cups'>

function toItem(row: ItemRow): BaseItem {
  return {
    id: row.id,
    position: row.position,
    name: row.nameSnapshot,
    qty: row.qty,
    options: optionLabels(row.optionsSnapshotJson),
    note: row.note,
    unitPriceVnd: row.unitPriceVnd,
    lineTotalVnd: row.lineTotalVnd,
  }
}

function toBoardOrder(row: OrderRow, baseItems: BaseItem[], doneCupNos: ReadonlySet<number>): BoardOrder {
  const { items, cupsDone, cupsTotal } = attachCups(row.status, baseItems, doneCupNos)
  return {
    id: row.id,
    publicCode: row.publicCode,
    orderNumber: row.orderNumber,
    dailyNumber: row.dailyNumber,
    status: row.status,
    fulfillmentType: row.fulfillmentType,
    paymentMethod: row.paymentMethod,
    paymentStatus: row.paymentStatus,
    latePayment: row.latePayment,
    tableName: row.tableLabel,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    address: typeof row.addressSnapshot === 'string' ? row.addressSnapshot : null,
    deliveryZoneName: row.deliveryZoneName,
    deliveryWardName: row.deliveryWardName,
    notes: row.notes,
    totalVnd: row.totalVnd,
    createdAt: row.createdAt.toISOString(),
    items,
    cupsDone,
    cupsTotal,
  }
}

function groupItems(rows: ItemRow[]): Map<string, BaseItem[]> {
  const grouped = new Map<string, BaseItem[]>()
  for (const row of rows) {
    const list = grouped.get(row.orderId) ?? []
    list.push(toItem(row))
    grouped.set(row.orderId, list)
  }
  return grouped
}

/** Ai đã hủy, cho các đơn CANCELLED trong `rows` (một truy vấn gộp; không có đơn hủy thì không truy vấn). */
async function cancelledByFor(db: DbOrTx, scope: OrderScope, rows: OrderRow[]): Promise<Map<string, CancelledBy>> {
  const ids = rows.filter(row => row.status === 'CANCELLED').map(row => row.id)
  const events = await listLatestCancelEvents(db, scope, ids)
  return new Map([...events].map(([id, event]) => [id, cancelledByFromEvent(event)]))
}

/** Cờ cảnh báo cho các đơn bếp còn phải làm: hai truy vấn gộp cho cả trang, không truy vấn theo từng đơn. */
/** Ly đã tick của các đơn còn tick được (NEW/PREPARING, và đơn đã hủy để thấy bếp làm tới đâu); đơn READY trở đi không cần đọc. */
async function doneCupsFor(db: DbOrTx, scope: OrderScope, rows: OrderRow[]): Promise<Map<string, Set<number>>> {
  const ids = rows.filter(row => !ALL_CUPS_DONE_STATUSES.includes(row.status)).map(row => row.id)
  const grouped = new Map<string, Set<number>>()
  for (const row of await listCupProgress(db, scope, ids)) {
    const set = grouped.get(row.orderId) ?? new Set<number>()
    set.add(row.cupNo)
    grouped.set(row.orderId, set)
  }
  return grouped
}

const NONE: ReadonlySet<number> = new Set()

/** Trạng thái đã qua bước bếp báo xong nhưng còn ở cột "Xong" của màn bếp (chờ giao khách). */
const READY_LANE_STATUSES: readonly OrderStatus[] = ['READY', 'DELIVERING']

/** Giờ bếp báo xong của các đơn đang ở cột "Xong" (một truy vấn gộp; trang không có đơn nào như vậy thì không truy vấn). */
function readyAtFor(db: DbOrTx, scope: OrderScope, rows: OrderRow[]): Promise<Map<string, Date>> {
  return listLatestReadyAt(db, scope, rows.filter(row => READY_LANE_STATUSES.includes(row.status)).map(row => row.id))
}

async function flagsFor(db: DbOrTx, scope: { orgId: string, storeId: string }, rows: OrderRow[], items: Map<string, BaseItem[]>, now: Date) {
  const open = rows.filter(row => FLAGGED_STATUSES.includes(row.status))
  const tableIds = [...new Set(open.flatMap(row => (row.tableId ? [row.tableId] : [])))]
  const phones = [...new Set(open.flatMap(row => (row.customerPhone ? [row.customerPhone] : [])))]
  const [openByTable, cancelsByPhone] = await Promise.all([
    countOpenOrdersByTable(db, scope, tableIds, FLAGGED_STATUSES),
    countGuestCancelsByPhone(db, scope, phones, vnDayRange(toVnDate(now)).from),
  ])
  return new Map(open.map(row => [row.id, buildOrderFlags({
    status: row.status,
    totalVnd: row.totalVnd,
    quantity: (items.get(row.id) ?? []).reduce((sum, item) => sum + item.qty, 0),
    tableOpenOrders: row.tableId ? (openByTable.get(row.tableId) ?? null) : null,
    phoneCancelsToday: row.customerPhone ? (cancelsByPhone.get(row.customerPhone) ?? 0) : null,
  })]))
}

export async function listBoard(
  db: DbOrTx,
  ctx: StoreContext,
  input: { tab: BoardTab, cursor?: string, limit?: number, sort?: 'oldest' | 'newest' },
): Promise<BoardResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const limit = input.limit ?? PAGE_SIZE
  const cursor = input.cursor ? decodeCursor(input.cursor) : undefined

  const now = new Date()
  const since = activeOrderSince(now)
  const [rows, counts, newOrderIds, preparingOrderIds, readyOrderIds, guestCancels, tableRequests] = await Promise.all([
    listOrders(db, scope, {
      statuses: TAB_STATUSES[input.tab],
      direction: input.tab === 'other' || input.sort === 'newest' ? 'desc' : 'asc',
      limit,
      cursor,
    }),
    countByStatus(db, scope),
    listStatusIds(db, scope, ['NEW'], { since, limit: STATUS_IDS_LIMIT }),
    listStatusIds(db, scope, ['PREPARING'], { since, limit: STATUS_IDS_LIMIT }),
    listStatusIds(db, scope, READY_ID_STATUSES, { since, limit: STATUS_IDS_LIMIT, newestBy: 'updatedAt' }),
    listRecentGuestCancels(db, scope, new Date(now.getTime() - GUEST_CANCEL_WINDOW_MS), GUEST_CANCEL_LIMIT),
    listOpenTableRequests(db, scope, now),
  ])

  const hasMore = rows.length > limit
  const page = hasMore ? rows.slice(0, limit) : rows
  const items = groupItems(await listItems(db, scope, page.map(row => row.order.id)))
  const last = page.at(-1)
  const pageRows = page.map(row => row.order)
  const [flags, cancelledBy, doneCups, readyAt] = await Promise.all([
    flagsFor(db, scope, pageRows, items, now),
    cancelledByFor(db, scope, pageRows),
    doneCupsFor(db, scope, pageRows),
    readyAtFor(db, scope, pageRows),
  ])

  return {
    orders: page.map(row => ({
      ...toBoardOrder(row.order, items.get(row.order.id) ?? [], doneCups.get(row.order.id) ?? NONE),
      flags: flags.get(row.order.id) ?? [],
      cancelledBy: cancelledBy.get(row.order.id) ?? null,
      ...(readyAt.has(row.order.id) ? { readyAt: readyAt.get(row.order.id)!.toISOString() } : {}),
    })),
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAtCursor, id: last.order.id }) : null,
    counts: {
      new: counts.NEW ?? 0,
      doing: counts.PREPARING ?? 0,
      ready: (counts.READY ?? 0) + (counts.DELIVERING ?? 0),
      awaiting_payment: counts.AWAITING_PAYMENT ?? 0,
      other: 0,
    },
    newOrderIds,
    preparingOrderIds,
    readyOrderIds,
    guestCancels: guestCancels.map(row => ({ id: row.id, publicCode: row.publicCode, dailyNumber: row.dailyNumber, at: row.at.toISOString() })),
    tableRequests,
    serverTime: now.toISOString(),
  }
}

export async function getOrderDetail(db: DbOrTx, ctx: StoreContext, orderId: string): Promise<OrderDetailResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const found = await findBoardRow(db, scope, orderId)
  if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  const [itemRows, eventRows, payment, cancelledBy, customer, doneCups] = await Promise.all([
    listItems(db, scope, [orderId]),
    listEvents(db, scope, orderId),
    findPayment(db, scope, orderId),
    cancelledByFor(db, scope, [found]),
    found.customerId ? findCustomerSummary(db, scope, found.customerId) : null,
    doneCupsFor(db, scope, [found]),
  ])
  return {
    order: { ...toBoardOrder(found, itemRows.map(toItem), doneCups.get(found.id) ?? NONE), cancelledBy: cancelledBy.get(found.id) ?? null },
    events: eventRows.map(event => ({
      id: event.id,
      eventType: event.eventType,
      fromState: event.fromState as OrderStatus | null,
      toState: event.toState as OrderStatus | null,
      actorName: event.actorName ?? event.actorEmail ?? null,
      metadata: (event.metadata as Record<string, unknown> | null) ?? null,
      createdAt: event.createdAt.toISOString(),
    })),
    payment: payment
      ? { method: payment.method, amountVnd: payment.amountVnd, note: payment.note, recordedAt: payment.recordedAt.toISOString() }
      : null,
    customer: customer ? toCustomerSummary(customer) : null,
  }
}

function toCustomerSummary(row: NonNullable<Awaited<ReturnType<typeof findCustomerSummary>>>): CustomerSummary {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    orderCount: row.orderCount,
    completedCount: row.completedCount,
    totalSpentVnd: row.totalSpentVnd,
    firstOrderAt: row.firstOrderAt?.toISOString() ?? null,
    lastOrderAt: row.lastOrderAt?.toISOString() ?? null,
  }
}

/** Đổi từ khóa đã phân loại thành bộ lọc truy vấn; `null` khi từ khóa không đủ để tìm. */
export function searchFilterFor(q: string, now: Date): OrderSearchFilter | null {
  const query = parseOrderQuery(q)
  switch (query.kind) {
    case 'empty': return null
    case 'order_number':
      return query.storeCode
        ? { kind: 'order_number', orderNumber: formatOrderNumber(query.storeCode, query.orderDate, query.dailyNumber) }
        : { kind: 'order_date_number', orderDate: query.orderDate, dailyNumber: query.dailyNumber }
    case 'digits4': return { kind: 'digits4', dailyNumber: Number(query.digits), phoneSuffix: query.digits, today: toVnDate(now) }
    case 'phone': return { kind: 'phone', phone: query.phone }
    case 'phone_suffix': return { kind: 'phone_suffix', digits: query.digits }
    case 'name': return { kind: 'name', patterns: query.tokens.map(token => `%${escapeLike(token)}%`) }
  }
}

/** Tìm lịch sử đơn của cửa hàng theo số đơn, số gọi, SĐT hoặc tên (tối đa 30 kết quả). */
export async function searchStoreOrders(db: DbOrTx, ctx: StoreContext, q: string): Promise<OrderSearchResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const filter = searchFilterFor(q, new Date())
  if (!filter) return { orders: [] }
  const rows = await searchOrders(db, scope, filter, SEARCH_LIMIT)
  const [itemRows, cancelledBy, doneCups] = await Promise.all([
    listItems(db, scope, rows.map(row => row.id)),
    cancelledByFor(db, scope, rows),
    doneCupsFor(db, scope, rows),
  ])
  const items = groupItems(itemRows)
  return {
    orders: rows.map(row => ({ ...toBoardOrder(row, items.get(row.id) ?? [], doneCups.get(row.id) ?? NONE), cancelledBy: cancelledBy.get(row.id) ?? null })),
  }
}

/** Số đơn tối đa mỗi nhóm trên TV bếp mở bằng link (TV tự lật trang; quá số này bếp xem ở trang Đơn hàng). */
const DISPLAY_LANE_LIMIT = 60

export interface KitchenDisplayLanes {
  waiting: KitchenDisplayOrder[]
  preparing: KitchenDisplayOrder[]
  done: KitchenDisplayOrder[]
}

/** Đơn cho TV bếp mở bằng link: chỉ các trường TV hiện (xem `KitchenDisplayOrder`), dựng tường minh từng trường. */
function toKitchenDisplayOrder(row: OrderRow, baseItems: BaseItem[], doneCupNos: ReadonlySet<number>, readyAt: Date | undefined): KitchenDisplayOrder {
  const { items, cupsDone, cupsTotal } = attachCups(row.status, baseItems, doneCupNos)
  return {
    id: row.id,
    dailyNumber: row.dailyNumber,
    status: row.status,
    fulfillmentType: row.fulfillmentType,
    tableName: row.tableLabel,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    items: items.map(item => ({ id: item.id, name: item.name, qty: item.qty, options: item.options, note: item.note, cups: item.cups })),
    cupsDone,
    cupsTotal,
    ...(readyAt ? { readyAt: readyAt.toISOString() } : {}),
  }
}

/**
 * Ba cột của bếp cho TV mở bằng link riêng (không đăng nhập): đơn chờ làm, đang làm, đã xong chờ giao, cũ nhất trước.
 * Mỗi nhóm lấy `DISPLAY_LANE_LIMIT` đơn **mới nhất** rồi mới xếp cũ nhất trước: tồn nhiều đơn bị bỏ quên thì đơn mới vẫn
 * lên TV. Không trả dữ liệu khách, tiền hay thanh toán, cũng không trả cờ cảnh báo (cờ "SĐT hay hủy" là dữ liệu nội bộ).
 */
export async function listKitchenDisplay(db: DbOrTx, scope: OrderScope): Promise<KitchenDisplayLanes> {
  const [cooking, finished] = await Promise.all([
    listOrders(db, scope, { statuses: ['NEW', 'PREPARING'], direction: 'desc', limit: DISPLAY_LANE_LIMIT }),
    listOrders(db, scope, { statuses: READY_LANE_STATUSES, direction: 'desc', limit: DISPLAY_LANE_LIMIT }),
  ])
  const rows = [...cooking.slice(0, DISPLAY_LANE_LIMIT).reverse(), ...finished.slice(0, DISPLAY_LANE_LIMIT).reverse()].map(row => row.order)
  const [itemRows, doneCups, readyAt] = await Promise.all([
    listItems(db, scope, rows.map(row => row.id)),
    doneCupsFor(db, scope, rows),
    readyAtFor(db, scope, rows),
  ])
  const items = groupItems(itemRows)
  const view = (row: OrderRow) => toKitchenDisplayOrder(row, items.get(row.id) ?? [], doneCups.get(row.id) ?? NONE, readyAt.get(row.id))
  const lanes: KitchenDisplayLanes = { waiting: [], preparing: [], done: [] }
  for (const row of rows) {
    if (row.status === 'NEW') lanes.waiting.push(view(row))
    else if (row.status === 'PREPARING') lanes.preparing.push(view(row))
    else lanes.done.push(view(row))
  }
  return lanes
}
