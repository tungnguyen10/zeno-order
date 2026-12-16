import { z } from 'zod'
import type { OrderStatus } from '#shared/enums'
import { cancelledByFromEvent, TAB_STATUSES, type BoardTab, type CancelledBy } from '#shared/order-flow'
import { escapeLike, formatOrderNumber, parseOrderQuery } from '#shared/order-number'
import { optionLabels } from '#shared/order-snapshot'
import type { BoardOrder, BoardOrderItem, BoardResponse, CustomerSummary, OrderDetailResponse, OrderSearchResponse } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { DbOrTx } from '../../db/client'
import { buildOrderFlags, FLAGGED_STATUSES } from '#shared/order-flags'
import { toVnDate, vnDayRange } from '#shared/vn-date'
import { countByStatus, countGuestCancelsByPhone, countOpenOrdersByTable, findBoardRow, findCustomerSummary, findPayment, listEvents, listItems, listLatestCancelEvents, listOrders, listRecentGuestCancels, listStatusIds, searchOrders, type OrderCursor, type OrderRow, type OrderScope, type OrderSearchFilter } from '../../repositories/orders'
import { AppError } from '../../utils/errors'

const PAGE_SIZE = 30
const SEARCH_LIMIT = 30
const NEW_IDS_LIMIT = 100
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

function toItem(row: ItemRow): BoardOrderItem {
  return {
    id: row.id,
    name: row.nameSnapshot,
    qty: row.qty,
    options: optionLabels(row.optionsSnapshotJson),
    note: row.note,
    unitPriceVnd: row.unitPriceVnd,
    lineTotalVnd: row.lineTotalVnd,
  }
}

function toBoardOrder(row: OrderRow, items: BoardOrderItem[]): BoardOrder {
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
  }
}

function groupItems(rows: ItemRow[]): Map<string, BoardOrderItem[]> {
  const grouped = new Map<string, BoardOrderItem[]>()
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
async function flagsFor(db: DbOrTx, scope: { orgId: string, storeId: string }, rows: OrderRow[], items: Map<string, BoardOrderItem[]>, now: Date) {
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
  input: { tab: BoardTab, cursor?: string, limit?: number },
): Promise<BoardResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const limit = input.limit ?? PAGE_SIZE
  const cursor = input.cursor ? decodeCursor(input.cursor) : undefined

  const now = new Date()
  const [rows, counts, newOrderIds, guestCancels] = await Promise.all([
    listOrders(db, scope, {
      statuses: TAB_STATUSES[input.tab],
      direction: input.tab === 'other' ? 'desc' : 'asc',
      limit,
      cursor,
    }),
    countByStatus(db, scope),
    listStatusIds(db, scope, 'NEW', NEW_IDS_LIMIT),
    listRecentGuestCancels(db, scope, new Date(now.getTime() - GUEST_CANCEL_WINDOW_MS), GUEST_CANCEL_LIMIT),
  ])

  const hasMore = rows.length > limit
  const page = hasMore ? rows.slice(0, limit) : rows
  const items = groupItems(await listItems(db, scope, page.map(row => row.order.id)))
  const last = page.at(-1)
  const pageRows = page.map(row => row.order)
  const [flags, cancelledBy] = await Promise.all([flagsFor(db, scope, pageRows, items, now), cancelledByFor(db, scope, pageRows)])

  return {
    orders: page.map(row => ({
      ...toBoardOrder(row.order, items.get(row.order.id) ?? []),
      flags: flags.get(row.order.id) ?? [],
      cancelledBy: cancelledBy.get(row.order.id) ?? null,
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
    guestCancels: guestCancels.map(row => ({ id: row.id, publicCode: row.publicCode, dailyNumber: row.dailyNumber, at: row.at.toISOString() })),
    serverTime: now.toISOString(),
  }
}

export async function getOrderDetail(db: DbOrTx, ctx: StoreContext, orderId: string): Promise<OrderDetailResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const found = await findBoardRow(db, scope, orderId)
  if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  const [itemRows, eventRows, payment, cancelledBy, customer] = await Promise.all([
    listItems(db, scope, [orderId]),
    listEvents(db, scope, orderId),
    findPayment(db, scope, orderId),
    cancelledByFor(db, scope, [found]),
    found.customerId ? findCustomerSummary(db, scope, found.customerId) : null,
  ])
  return {
    order: { ...toBoardOrder(found, itemRows.map(toItem)), cancelledBy: cancelledBy.get(found.id) ?? null },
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
  const [itemRows, cancelledBy] = await Promise.all([listItems(db, scope, rows.map(row => row.id)), cancelledByFor(db, scope, rows)])
  const items = groupItems(itemRows)
  return {
    orders: rows.map(row => ({ ...toBoardOrder(row, items.get(row.id) ?? []), cancelledBy: cancelledBy.get(row.id) ?? null })),
  }
}
