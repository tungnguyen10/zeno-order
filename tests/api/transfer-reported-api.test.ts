import { fileURLToPath } from 'node:url'
import { setup } from '@nuxt/test-utils/e2e'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { orders, rateLimits, stores } from '../../server/db/schema'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { call } from '../support/http'
import { findForbiddenKeys } from '../support/json'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount, setupBankQr } from '../support/payment-fixtures'

await setup({ rootDir: fileURLToPath(new URL('../..', import.meta.url)), server: true, build: true, nuxtConfig: { typescript: { typeCheck: false } } })

let manual: Awaited<ReturnType<typeof createTenant>>
let auto: Awaited<ReturnType<typeof createTenant>>

beforeAll(async () => {
  await resetDb()
  manual = await createTenant('trm')
  await createPaymentAccount(manual.store, { qrCheckedAt: new Date() })
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, manual.store.id))
  auto = await createTenant('tra')
  await setupBankQr(auto.store)
})
beforeEach(async () => { await getDb().delete(rateLimits) })
afterAll(closeDb)

async function order(store: { id: string, orgId: string }, over: Partial<typeof orders.$inferInsert> = {}) {
  const token = generateToken(32)
  const row = await createOrderRow(store, { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING', guestTokenHash: hashToken(token), ...over })
  return { token, id: row.id }
}
const report = (token: string) => call('POST', `/api/public/orders/${token}/transfer-reported`, null)
const reportedAtOf = async (id: string) => (await getDb().select({ at: orders.transferReportedAt }).from(orders).where(eq(orders.id, id)))[0]!.at

describe('POST /api/public/orders/:token/transfer-reported', () => {
  it('answers 404 identically for an unknown token and a malformed one', async () => {
    const unknown = await report('A'.repeat(43))
    const malformed = await report('not-a-token')
    expect(unknown).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } })
    expect(malformed.status).toBe(404)
    expect(malformed.body).toEqual(unknown.body)
  })

  it('records the report (200, no-store) and stays idempotent on repeat', async () => {
    const o = await order(manual.store)
    const first = await report(o.token)
    expect(first.status).toBe(200)
    expect(first.headers.get('cache-control')).toBe('no-store')
    expect(Object.keys(first.body)).toEqual(['reportedAt'])
    expect(findForbiddenKeys(first.body)).toEqual([])
    expect(JSON.stringify(first.body)).not.toContain(manual.store.id)
    expect((await reportedAtOf(o.id))?.toISOString()).toBe(first.body.reportedAt)

    const again = await report(o.token)
    expect(again.status).toBe(200)
    expect(again.body).toEqual(first.body)
    expect((await reportedAtOf(o.id))?.toISOString()).toBe(first.body.reportedAt)
  })

  it('shows the report on the public order view without leaking ids', async () => {
    const o = await order(manual.store)
    expect((await call('GET', `/api/public/orders/${o.token}`)).body).toMatchObject({ manualConfirm: true, transferReportedAt: null })
    const { body } = await report(o.token)
    const view = await call('GET', `/api/public/orders/${o.token}`)
    expect(view.body).toMatchObject({ manualConfirm: true, transferReportedAt: body.reportedAt })
    expect(findForbiddenKeys(view.body)).toEqual([])
    expect(JSON.stringify(view.body)).not.toContain(manual.store.id)
    expect(JSON.stringify(view.body)).not.toContain(manual.org.id)
  })

  it('answers 409 for paid, cancelled and AUTO-mode orders and writes nothing', async () => {
    const paid = await order(manual.store, { status: 'NEW', paymentStatus: 'PAID' })
    const cancelled = await order(manual.store, { status: 'CANCELLED', paymentStatus: 'UNPAID' })
    const viaAuto = await order(auto.store)
    for (const o of [paid, cancelled, viaAuto]) {
      expect(await report(o.token)).toMatchObject({ status: 409, body: { code: 'STATUS_CONFLICT' } })
      expect(await reportedAtOf(o.id)).toBeNull()
    }
  })

  it('answers 409 for a cash-on-receipt order', async () => {
    const cod = await order(manual.store, { paymentMethod: 'PAY_ON_RECEIPT', status: 'NEW', paymentStatus: 'UNPAID' })
    expect(await report(cod.token)).toMatchObject({ status: 409, body: { code: 'STATUS_CONFLICT' } })
  })

  it('rate limits the 11th call in the window (429) on the shared repay key', async () => {
    const o = await order(manual.store)
    for (let i = 0; i < 10; i++) expect((await report(o.token)).status).toBe(200)
    const limited = await report(o.token)
    expect(limited).toMatchObject({ status: 429, body: { code: 'RATE_LIMITED' } })
    expect(limited.headers.get('cache-control')).toBe('no-store')
    expect((await getDb().select({ key: rateLimits.key }).from(rateLimits)).map(r => r.key)).toContain(`repay:${o.id}`)
  })
})
