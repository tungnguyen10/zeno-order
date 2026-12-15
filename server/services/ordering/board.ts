import { z } from 'zod'
import type { OrderStatus } from '#shared/enums'
import { TAB_STATUSES, type BoardTab } from '#shared/order-flow'
import { optionLabels } from '#shared/order-snapshot'
import type { BoardOrder, BoardOrderItem, BoardResponse, OrderDetailResponse } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { DbOrTx } from '../../db/client'
import { buildOrderFlags, FLAGGED_STATUSES } from '#shared/order-flags'
import { toVnDate, vnDayRange } from '#shared/vn-date'
import { countByStatus, countGuestCancelsByPhone, countOpenOrdersByTable, findBoardRow, findPayment, listEvents, listItems, listOrders, listRecentGuestCancels, listStatusIds, type OrderCursor, type OrderRow } from '../../repositories/orders'
import { AppError } from '../../utils/errors'

const PAGE_SIZE = 30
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
  const flags = await flagsFor(db, scope, page.map(row => row.order), items, now)

  return {
    orders: page.map(row => ({ ...toBoardOrder(row.order, items.get(row.order.id) ?? []), flags: flags.get(row.order.id) ?? [] })),
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAtCursor, id: last.order.id }) : null,
    counts: {
      new: counts.NEW ?? 0,
      doing: counts.PREPARING ?? 0,
      ready: (counts.READY ?? 0) + (counts.DELIVERING ?? 0),
      awaiting_payment: counts.AWAITING_PAYMENT ?? 0,
      other: 0,
    },
    newOrderIds,
    guestCancels: guestCancels.map(row => ({ id: row.id, publicCode: row.publicCode, at: row.at.toISOString() })),
    serverTime: now.toISOString(),
  }
}

export async function getOrderDetail(db: DbOrTx, ctx: StoreContext, orderId: string): Promise<OrderDetailResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const found = await findBoardRow(db, scope, orderId)
  if (!found) throw new AppError('NOT_FOUND', 'Không tìm thấy')
  const [itemRows, eventRows, payment] = await Promise.all([
    listItems(db, scope, [orderId]),
    listEvents(db, scope, orderId),
    findPayment(db, scope, orderId),
  ])
  return {
    order: toBoardOrder(found, itemRows.map(toItem)),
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
  }
}
