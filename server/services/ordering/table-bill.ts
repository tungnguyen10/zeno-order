import { and, asc, eq, gte, ne, sql } from 'drizzle-orm'
import { optionLabels } from '#shared/order-snapshot'
import { TABLE_BILL_MAX_ORDERS, type CollectTableBillInput } from '#shared/schemas/orders'
import { TABLE_REQUEST_ORDER_MAX_AGE_MS } from '#shared/table-requests'
import type { CollectTableBillResponse, TableBillOrder, TableBillResponse } from '#shared/types/orders'
import type { StoreContext } from '../../auth/guards'
import type { Db, DbOrTx } from '../../db/client'
import { orders } from '../../db/schema'
import { listItems, type OrderScope } from '../../repositories/orders'
import { AppError } from '../../utils/errors'
import { collectCashInTx } from './record-cash-payment'
import { closeOpenBillRequests } from './table-requests'

const notFound = () => new AppError('NOT_FOUND', 'Không tìm thấy')
const notAtTable = () => new AppError('VALIDATION_FAILED', 'Đơn này không gắn với bàn nào', { reason: 'NOT_AT_TABLE' })
const billChanged = () => new AppError('STATUS_CONFLICT', 'Bàn vừa có thay đổi (đơn mới hoặc đơn đã được thu riêng), xem lại phiếu rồi thu', { reason: 'TABLE_BILL_CHANGED' })

/** Bàn của một đơn tại bàn trong cửa hàng này; đơn mang đi, giao hàng hay không có bàn thì không có phiếu thu cả bàn. */
async function tableOf(db: DbOrTx, scope: OrderScope, orderId: string) {
  const [row] = await db
    .select({ tableId: orders.tableId, tableName: orders.tableLabel, fulfillmentType: orders.fulfillmentType })
    .from(orders)
    .where(and(eq(orders.orgId, scope.orgId), eq(orders.storeId, scope.storeId), eq(orders.id, orderId)))
    .limit(1)
  if (!row) throw notFound()
  if (row.fulfillmentType !== 'DINE_IN' || !row.tableId) throw notAtTable()
  return { tableId: row.tableId, tableName: row.tableName }
}

/**
 * Đơn còn phải thu của một bàn: tại bàn, trả khi nhận (tiền mặt), chưa trả, chưa hủy, đặt trong 12 giờ qua (cùng cửa sổ
 * với "gọi nhân viên"), cũ nhất trước. Đơn chuyển khoản không nằm ở đây: tiền đã về hoặc đang chờ ngân hàng.
 */
async function unpaidOrdersOfTable(db: DbOrTx, scope: OrderScope, tableId: string, now: Date) {
  return db
    .select({ id: orders.id, publicCode: orders.publicCode, dailyNumber: orders.dailyNumber, status: orders.status, totalVnd: orders.totalVnd, createdAt: orders.createdAt })
    .from(orders)
    .where(and(
      eq(orders.orgId, scope.orgId),
      eq(orders.storeId, scope.storeId),
      eq(orders.tableId, tableId),
      eq(orders.fulfillmentType, 'DINE_IN'),
      eq(orders.paymentMethod, 'PAY_ON_RECEIPT'),
      eq(orders.paymentStatus, 'UNPAID'),
      ne(orders.status, 'CANCELLED'),
      gte(orders.createdAt, new Date(now.getTime() - TABLE_REQUEST_ORDER_MAX_AGE_MS)),
    ))
    .orderBy(asc(orders.createdAt), asc(orders.id))
    .limit(TABLE_BILL_MAX_ORDERS)
}

export async function getTableBill(db: DbOrTx, ctx: StoreContext, orderId: string, now = new Date()): Promise<TableBillResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  const table = await tableOf(db, scope, orderId)
  const rows = await unpaidOrdersOfTable(db, scope, table.tableId, now)
  const items = await listItems(db, scope, rows.map(row => row.id))
  const byOrder = new Map<string, TableBillOrder['items']>()
  for (const item of items) {
    const list = byOrder.get(item.orderId) ?? []
    list.push({ name: item.nameSnapshot, qty: item.qty, options: optionLabels(item.optionsSnapshotJson) })
    byOrder.set(item.orderId, list)
  }
  const billOrders: TableBillOrder[] = rows.map(row => ({
    id: row.id,
    publicCode: row.publicCode,
    dailyNumber: row.dailyNumber,
    status: row.status,
    totalVnd: row.totalVnd,
    createdAt: row.createdAt.toISOString(),
    items: byOrder.get(row.id) ?? [],
  }))
  return { tableName: table.tableName, orders: billOrders, totalVnd: billOrders.reduce((sum, order) => sum + order.totalVnd, 0) }
}

/**
 * Thu tiền mặt cả bàn trong một transaction: mỗi đơn một dòng order_payments và một event như thu từng đơn, rồi đóng các
 * yêu cầu "xin thanh toán" của bàn. Phiếu nhân viên đang thấy phải khớp đúng danh sách và tổng tiền hiện tại, không thì
 * không thu đơn nào.
 */
export async function collectTableBill(db: Db, ctx: StoreContext, orderId: string, input: CollectTableBillInput, now = new Date()): Promise<CollectTableBillResponse> {
  const scope = { orgId: ctx.orgId, storeId: ctx.storeId }
  return db.transaction(async (tx) => {
    const table = await tableOf(tx, scope, orderId)
    // Một lần thu cho một bàn tại một thời điểm: hai máy bấm "Đã thu" cùng lúc thì máy sau thấy phiếu đã đổi.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`table-bill:${ctx.storeId}:${table.tableId}`}, 0))`)
    const rows = await unpaidOrdersOfTable(tx, scope, table.tableId, now)
    const wanted = new Set(input.orderIds)
    const total = rows.reduce((sum, row) => sum + row.totalVnd, 0)
    if (rows.length === 0 || wanted.size !== input.orderIds.length || rows.length !== wanted.size || rows.some(row => !wanted.has(row.id)) || total !== input.expectedTotalVnd) {
      throw billChanged()
    }
    const note = `Thu cả bàn${table.tableName ? ` ${table.tableName}` : ''} (${rows.length} đơn)`
    for (const row of rows) await collectCashInTx(tx, scope, row, ctx.userId, note)
    await closeOpenBillRequests(tx, scope, rows.map(row => row.id), ctx.userId, now)
    return { paidCount: rows.length, totalVnd: total }
  })
}
