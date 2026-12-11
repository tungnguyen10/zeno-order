import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkoutInputSchema } from '#shared/schemas/checkout'
import { closeDb, getDb } from '../../server/db/client'
import { pushSubscriptions, stores } from '../../server/db/schema'
import { setMemberTransferPermission } from '../../server/services/identity/team'
import { createOrder } from '../../server/services/ordering/create-order'
import { listTransferConfirmers } from '../../server/services/payments/transfer-permission'
import { notifyTransferPending } from '../../server/services/push/notify'
import { listStoreSubscriptions } from '../../server/services/push/subscriptions'
import { webpush } from '../../server/services/push/vapid'
import { openStore, pickupBody, seedMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createPaymentAccount, ownerCtx, setupBankQr } from '../support/payment-fixtures'

type Tenant = Awaited<ReturnType<typeof createTenant>>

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

const scopeOf = (t: Tenant) => ({ orgId: t.org.id, storeId: t.store.id })

/** Owner, a staff member allowed to confirm transfers, and a plain staff member — one device each. */
async function seedDevices(t: Tenant) {
  const allowed = await addStaff(t.store)
  const plain = await addStaff(t.store)
  await setMemberTransferPermission(getDb(), ownerCtx(t), allowed.userId, true)
  const endpoints = { owner: 'https://push.example/owner', allowed: 'https://push.example/allowed', plain: 'https://push.example/plain' }
  for (const [user, endpoint] of [[t.owner, endpoints.owner], [allowed, endpoints.allowed], [plain, endpoints.plain]] as const) {
    await getDb().insert(pushSubscriptions).values({ orgId: t.org.id, storeId: t.store.id, userId: user.userId, endpoint, p256dh: 'k', auth: 'a' })
  }
  return { allowed, plain, endpoints }
}

describe('pending-transfer push recipients', () => {
  it('only owners and permitted staff devices receive them', async () => {
    const t = await createTenant('tpu')
    const { allowed } = await seedDevices(t)
    const subs = await listStoreSubscriptions(getDb(), scopeOf(t), await listTransferConfirmers(getDb(), scopeOf(t)))
    expect(subs.map(s => s.userId).sort()).toEqual([t.owner.userId, allowed.userId].sort())
  })

  it('an empty recipient list selects nobody (not everybody)', async () => {
    const t = await createTenant('tpe')
    await seedDevices(t)
    expect(await listStoreSubscriptions(getDb(), scopeOf(t), [])).toEqual([])
    expect(await listStoreSubscriptions(getDb(), scopeOf(t))).toHaveLength(3)
  })

  it('notifyTransferPending sends to confirmers only and a dead endpoint is pruned', async () => {
    const t = await createTenant('tpn')
    const { endpoints } = await seedDevices(t)
    const send = vi.spyOn(webpush, 'sendNotification').mockImplementation(async (sub) => {
      if (sub.endpoint === endpoints.allowed) throw Object.assign(new Error('gone'), { statusCode: 410 })
      return {} as never
    })

    await notifyTransferPending(getDb(), scopeOf(t), { publicCode: 'A12', totalVnd: 70_000 }, true)

    expect(send.mock.calls.map(([sub]) => sub.endpoint).sort()).toEqual([endpoints.owner, endpoints.allowed].sort())
    expect(JSON.parse(send.mock.calls[0]![1] as string)).toMatchObject({ title: 'Khách báo đã chuyển · Đơn #A12', tag: 'transfer-A12' })
    const left = await getDb().select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions)
    expect(left.map(r => r.endpoint).sort()).toEqual([endpoints.owner, endpoints.plain].sort())
  })
})

describe('createOrder pending-transfer push', () => {
  const placeBankQr = (t: Tenant, menu: Awaited<ReturnType<typeof seedMenu>>, body = pickupBody(menu, { paymentMethod: 'BANK_QR' })) =>
    createOrder(getDb(), { slug: t.store.slug, input: checkoutInputSchema.parse(body), ip: '203.0.113.7' })

  it('MANUAL store: a new BANK_QR order pushes confirmers only', async () => {
    const t = await createTenant('tpm')
    await openStore(t.store.id)
    const menu = await seedMenu(t.store)
    await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
    await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
    const { endpoints } = await seedDevices(t)
    const send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never)

    const body = pickupBody(menu, { paymentMethod: 'BANK_QR' })
    const { response, replayed } = await placeBankQr(t, menu, body)
    expect(replayed).toBe(false)
    expect(response.status).toBe('AWAITING_PAYMENT')
    expect(send.mock.calls.map(([sub]) => sub.endpoint).sort()).toEqual([endpoints.owner, endpoints.allowed].sort())
    expect(JSON.parse(send.mock.calls[0]![1] as string)).toMatchObject({ title: `Đơn #${response.publicCode} chờ xác nhận chuyển khoản`, tag: `transfer-${response.publicCode}` })

    // A replay of the same request must not push again.
    send.mockClear()
    const again = await placeBankQr(t, menu, body)
    expect(again.replayed).toBe(true)
    expect(send).not.toHaveBeenCalled()
  })

  it('AUTO store: a new BANK_QR order does not push anyone', async () => {
    const t = await createTenant('tpa')
    await openStore(t.store.id)
    const menu = await seedMenu(t.store)
    await setupBankQr(t.store)
    await seedDevices(t)
    const send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never)

    const { response } = await placeBankQr(t, menu)
    expect(response.status).toBe('AWAITING_PAYMENT')
    expect(send).not.toHaveBeenCalled()
  })
})
