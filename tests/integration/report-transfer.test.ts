import { createEvent } from 'h3'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { orders, pushSubscriptions, stores } from '../../server/db/schema'
import { reportTransfer } from '../../server/services/payments/report-transfer'
import { webpush } from '../../server/services/push/vapid'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount, setupBankQr } from '../support/payment-fixtures'

beforeAll(() => {
  const keys = webpush.generateVAPIDKeys()
  vi.stubEnv('VAPID_PUBLIC_KEY', keys.publicKey)
  vi.stubEnv('VAPID_PRIVATE_KEY', keys.privateKey)
  vi.stubEnv('VAPID_SUBJECT', 'mailto:test@example.com')
})
beforeEach(async () => { await resetDb() })
afterEach(() => { vi.restoreAllMocks() })
afterAll(async () => {
  vi.unstubAllEnvs()
  await closeDb()
})

async function manualTenant(label: string) {
  const t = await createTenant(label)
  await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
  return t
}
const refOf = (t: Awaited<ReturnType<typeof createTenant>>, orderId: string) => ({ orgId: t.org.id, storeId: t.store.id, orderId })
const pendingQr = { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' } as const

it('records the first report only, idempotently', async () => {
  const t = await manualTenant('rt1')
  const order = await createOrderRow(t.store, pendingQr)
  const first = await reportTransfer(getDb(), refOf(t, order.id), new Date('2026-12-10T03:00:00Z'))
  const second = await reportTransfer(getDb(), refOf(t, order.id), new Date('2026-12-10T03:05:00Z'))
  expect(first.reported).toBe(true)
  expect(second.reported).toBe(false)
  expect(second.reportedAt.toISOString()).toBe('2026-12-10T03:00:00.000Z')
  const [row] = await getDb().select().from(orders).where(eq(orders.id, order.id))
  expect(row!.transferReportedAt?.toISOString()).toBe('2026-12-10T03:00:00.000Z')
})

it('refuses paid, cancelled and AUTO-mode orders without writing', async () => {
  const t = await manualTenant('rt2')
  const paid = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'NEW', paymentStatus: 'PAID' })
  const cancelled = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'CANCELLED', paymentStatus: 'UNPAID' })
  for (const order of [paid, cancelled]) {
    await expect(reportTransfer(getDb(), refOf(t, order.id))).rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
  }
  const auto = await createTenant('rt3')
  await setupBankQr(auto.store)
  const autoOrder = await createOrderRow(auto.store, pendingQr)
  await expect(reportTransfer(getDb(), refOf(auto, autoOrder.id))).rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
  const rows = await getDb().select({ at: orders.transferReportedAt }).from(orders)
  expect(rows.every(r => r.at === null)).toBe(true)
})

it('route pushes to confirmers on the first report only and answers the stored timestamp', async () => {
  const t = await manualTenant('rt4')
  const token = generateToken(32)
  const order = await createOrderRow(t.store, { ...pendingQr, guestTokenHash: hashToken(token) })
  await getDb().insert(pushSubscriptions).values({ orgId: t.org.id, storeId: t.store.id, userId: t.owner.userId, endpoint: 'https://push.example/owner', p256dh: 'k', auth: 'a' })
  const send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never)
  const { default: handler } = await import('../../server/api/public/orders/[token]/transfer-reported.post')
  const post = async () => {
    const req = new IncomingMessage(new Socket())
    req.method = 'POST'
    req.url = `/api/public/orders/${token}/transfer-reported`
    const res = new ServerResponse(req)
    const event = createEvent(req, res)
    event.context.params = { token }
    return { body: await handler(event) as { reportedAt: string }, status: res.statusCode, cache: res.getHeader('cache-control') }
  }

  const first = await post()
  const second = await post()

  expect(first.status).toBe(200)
  expect(first.cache).toBe('no-store')
  expect(second.body.reportedAt).toBe(first.body.reportedAt)
  expect(send).toHaveBeenCalledTimes(1)
  expect(JSON.parse(send.mock.calls[0]![1] as string)).toMatchObject({ tag: `transfer-${order.publicCode}` })
})
