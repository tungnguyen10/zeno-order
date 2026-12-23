import { and, asc, count, eq, isNotNull, min } from 'drizzle-orm'
import { ORDER_STATUSES, type OrderStatus } from '#shared/enums'
import { ALL_CUPS_DONE_STATUSES, canGuestCancel, CUP_TICK_STATUSES } from '#shared/order-flow'
import type { PublicOrderView } from '#shared/types/order'
import { maskPhone } from '#shared/phone'
import type { DbOrTx } from '../../db/client'
import { orderCupProgress, orderEvents, orderItems, orders, stores } from '../../db/schema'
import { AppError } from '../../utils/errors'
import { hashToken } from '../../utils/tokens'
import { getActiveQrForOrder } from '../payments/attempts'
import { openRequestKindsFor } from './table-requests'

// Tokens are 32 random bytes in base64url; anything else cannot match, so skip the database.
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/

const isOrderStatus = (value: string | null): value is OrderStatus => (ORDER_STATUSES as readonly (string | null)[]).includes(value)

const notFound = () =>new AppError('NOT_FOUND', 'Không tìm thấy đơn hàng')

export async function getPublicOrderView(db: DbOrTx, token: string): Promise<PublicOrderView> {
  if (!TOKEN_SHAPE.test(token)) throw notFound()

  const [order] = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      publicCode: orders.publicCode,
      orderNumber: orders.orderNumber,
      dailyNumber: orders.dailyNumber,
      status: orders.status,
      paymentStatus: orders.paymentStatus,
      paymentMethod: orders.paymentMethod,
      fulfillmentType: orders.fulfillmentType,
      tableLabel: orders.tableLabel,
      deliveryZoneName: orders.deliveryZoneName,
      deliveryWardName: orders.deliveryWardName,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      subtotalVnd: orders.subtotalVnd,
      deliveryFeeVnd: orders.deliveryFeeVnd,
      totalVnd: orders.totalVnd,
      createdAt: orders.createdAt,
      orgId: orders.orgId,
      tableId: orders.tableId,
      storeName: stores.name,
      storeSlug: stores.slug,
    })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(eq(orders.guestTokenHash, hashToken(token)))
    .limit(1)
  if (!order) throw notFound()

  const items = await db
    .select({
      name: orderItems.nameSnapshot,
      quantity: orderItems.qty,
      unitPriceVnd: orderItems.unitPriceVnd,
      lineTotalVnd: orderItems.lineTotalVnd,
      options: orderItems.optionsSnapshotJson,
      note: orderItems.note,
    })
    .from(orderItems)
    .where(and(eq(orderItems.storeId, order.storeId), eq(orderItems.orderId, order.id)))
    .orderBy(asc(orderItems.position))

  // Lần đầu vào mỗi trạng thái; sự kiện CALLED không có to_state nên gọi lại số không làm đổi giờ "món đã xong".
  const reached = await db
    .select({ status: orderEvents.toState, at: min(orderEvents.createdAt) })
    .from(orderEvents)
    .where(and(eq(orderEvents.storeId, order.storeId), eq(orderEvents.orderId, order.id), isNotNull(orderEvents.toState)))
    .groupBy(orderEvents.toState)
  const timeline = reached
    .filter((row): row is { status: OrderStatus, at: Date } => isOrderStatus(row.status) && row.at !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(row => ({ status: row.status, at: row.at.toISOString() }))

  const cupsTotal = items.reduce((sum, item) => sum + item.quantity, 0)
  const cupsDone = ALL_CUPS_DONE_STATUSES.includes(order.status)
    ? cupsTotal
    : CUP_TICK_STATUSES.includes(order.status)
      ? (await db
          .select({ n: count() })
          .from(orderCupProgress)
          .where(and(eq(orderCupProgress.storeId, order.storeId), eq(orderCupProgress.orderId, order.id))))[0]?.n ?? 0
      : 0

  // Deliberately omitted: order id, org/store ids, full phone, address, order-level note.
  return {
    publicCode: order.publicCode,
    orderNumber: order.orderNumber,
    dailyNumber: order.dailyNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    fulfillmentType: order.fulfillmentType,
    tableLabel: order.tableLabel,
    deliveryZoneName: order.deliveryZoneName,
    deliveryWardName: order.deliveryWardName,
    customerName: order.customerName,
    phoneMasked: maskPhone(order.customerPhone),
    items: items.map(item => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceVnd: item.unitPriceVnd,
      lineTotalVnd: item.lineTotalVnd,
      options: item.options.map(option => ({ name: option.valueName, priceDeltaVnd: option.priceDeltaVnd })),
      note: item.note,
    })),
    subtotalVnd: order.subtotalVnd,
    deliveryFeeVnd: order.deliveryFeeVnd,
    totalVnd: order.totalVnd,
    createdAt: order.createdAt.toISOString(),
    store: { name: order.storeName, slug: order.storeSlug },
    qr: order.paymentMethod === 'BANK_QR' && order.status === 'AWAITING_PAYMENT' && order.paymentStatus === 'PENDING'
      ? await getActiveQrForOrder(db, { storeId: order.storeId, orderId: order.id })
      : null,
    canGuestCancel: canGuestCancel(order),
    timeline,
    cupsDone,
    cupsTotal,
    openRequests: order.fulfillmentType === 'DINE_IN' && order.tableId
      ? await openRequestKindsFor(db, { orgId: order.orgId, storeId: order.storeId }, order.id)
      : [],
  }
}
