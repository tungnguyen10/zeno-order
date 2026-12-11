import { inArray } from 'drizzle-orm'
import type { FulfillmentType } from '#shared/enums'
import { formatVnd } from '#shared/money'
import { FULFILLMENT_LABELS } from '#shared/order-flow'
import type { Db } from '../../db/client'
import { pushSubscriptions } from '../../db/schema'
import { logger } from '../../utils/logger'
import { listTransferConfirmers } from '../payments/transfer-permission'
import { listStoreSubscriptions } from './subscriptions'
import { configureVapid, pushConfigured, webpush } from './vapid'

export interface NewOrderInfo {
  publicCode: string
  fulfillmentType: FulfillmentType
  totalVnd: number
}

export interface OrderNotification {
  title: string
  body: string
  url: string
  tag: string
}

export function buildOrderNotification(order: NewOrderInfo): OrderNotification {
  return {
    title: `Đơn mới #${order.publicCode}`,
    body: `${FULFILLMENT_LABELS[order.fulfillmentType]} · ${formatVnd(order.totalVnd)}`,
    url: '/app/orders',
    tag: `order-${order.publicCode}`,
  }
}

export function buildTransferPendingNotification(order: { publicCode: string, totalVnd: number }, reported: boolean): OrderNotification {
  return {
    title: reported ? `Khách báo đã chuyển · Đơn #${order.publicCode}` : `Đơn #${order.publicCode} chờ xác nhận chuyển khoản`,
    body: `${formatVnd(order.totalVnd)} · Mở app ngân hàng để kiểm tra`,
    url: '/app/orders',
    tag: `transfer-${order.publicCode}`,
  }
}

async function sendToSubscriptions(db: Db, subs: Awaited<ReturnType<typeof listStoreSubscriptions>>, payload: string): Promise<void> {
  if (subs.length === 0) return
  configureVapid()
  const results = await Promise.allSettled(subs.map(sub =>
    webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload)))

  const gone: string[] = []
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const status = (result.reason as { statusCode?: number } | null)?.statusCode
      if (status === 404 || status === 410) gone.push(subs[index]!.endpoint)
    }
  })
  if (gone.length > 0) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, gone))
}

/** Best-effort push to the store's owner/staff devices. Never throws into the order flow; prunes dead endpoints. */
export async function notifyNewOrder(db: Db, scope: { orgId: string, storeId: string }, order: NewOrderInfo): Promise<void> {
  if (!pushConfigured()) return
  try {
    const subs = await listStoreSubscriptions(db, scope)
    await sendToSubscriptions(db, subs, JSON.stringify(buildOrderNotification(order)))
  }
  catch (err) {
    logger.warn('push.notify_failed', { storeId: scope.storeId, err })
  }
}

/** Best-effort push to the owners and staff allowed to confirm transfers. */
export async function notifyTransferPending(db: Db, scope: { orgId: string, storeId: string }, order: { publicCode: string, totalVnd: number }, reported = false): Promise<void> {
  if (!pushConfigured()) return
  try {
    const subs = await listStoreSubscriptions(db, scope, await listTransferConfirmers(db, scope))
    await sendToSubscriptions(db, subs, JSON.stringify(buildTransferPendingNotification(order, reported)))
  }
  catch (err) {
    logger.warn('push.notify_failed', { storeId: scope.storeId, err })
  }
}
