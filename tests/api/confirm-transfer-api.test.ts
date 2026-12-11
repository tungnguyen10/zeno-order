import { fileURLToPath } from 'node:url'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { paymentAttempts, storeMembers, stores } from '../../server/db/schema'
import { createTestAuth } from '../support/auth'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount } from '../support/payment-fixtures'

const auth = await createTestAuth()
process.env.AUTH_TEST_JWKS = auth.jwksJson
await setup({ rootDir: fileURLToPath(new URL('../..', import.meta.url)), server: true, build: true, nuxtConfig: { typescript: { typeCheck: false } } })

let a: Awaited<ReturnType<typeof createTenant>>
const tokens: Record<string, string> = {}
let accountId = ''
beforeAll(async () => {
  await resetDb()
  a = await createTenant('cta')
  const b = await createTenant('ctb')
  accountId = (await createPaymentAccount(a.store, { qrCheckedAt: new Date() })).id
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, a.store.id))
  const allowed = await addStaff(a.store)
  const plain = await addStaff(a.store)
  const disabled = await addStaff(a.store, { status: 'DISABLED' })
  await getDb().update(storeMembers).set({ canConfirmTransfers: true }).where(eq(storeMembers.userId, allowed.userId))
  await getDb().update(storeMembers).set({ canConfirmTransfers: true }).where(eq(storeMembers.userId, disabled.userId))
  const sign = (u: { userId: string, email: string }) => auth.sign({ sub: u.userId, email: u.email, emailVerified: true })
  Object.assign(tokens, { owner: await sign(a.owner), allowed: await sign(allowed), plain: await sign(plain), disabled: await sign(disabled), outsider: await sign(b.owner) })
})
afterAll(closeDb)

async function pending() {
  const order = await createOrderRow(a.store, { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' })
  await getDb().insert(paymentAttempts).values({ orgId: a.org.id, storeId: a.store.id, orderId: order.id, accountId, bankCode: 'VCB', accountNumber: '9988776655', accountHolder: 'NGUYEN VAN A', paymentCode: `ZO${order.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`, transferContent: 'ZO', expectedAmountVnd: 50_000, expiresAt: new Date(Date.now() + 900_000) })
  return order
}

async function confirm(orderId: string, token?: string) {
  const res = await fetch(`/api/stores/${a.store.id}/orders/${orderId}/confirm-transfer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ expectedPaymentStatus: 'PENDING' }),
  })
  return { status: res.status, cache: res.headers.get('cache-control') }
}

it.each([
  ['anonymous', undefined, 401],
  ['outsider', 'outsider', 404],
  ['disabled staff', 'disabled', 404],
  ['staff without permission', 'plain', 403],
  ['permitted staff', 'allowed', 200],
  ['owner', 'owner', 200],
] as const)('%s → %i', async (_label, who, status) => {
  const order = await pending()
  expect(await confirm(order.id, who ? tokens[who] : undefined)).toEqual({ status, cache: 'no-store' })
})
