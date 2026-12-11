import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { findBankQrReceiver, storeTransferMode } from '../../server/services/payments/attempts'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { createPaymentAccount, setupBankQr } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

const scopeOf = (t: Awaited<ReturnType<typeof createTenant>>) => ({ orgId: t.org.id, storeId: t.store.id })
const enableManual = (storeId: string, on = true) => getDb().update(stores).set({ manualTransferEnabled: on }).where(eq(stores.id, storeId))

describe('storeTransferMode', () => {
  it('is null without a QR-checked account', async () => {
    const t = await createTenant('tm1')
    await createPaymentAccount(t.store)
    await enableManual(t.store.id)
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBeNull()
  })

  it('is null for a QR-checked account while manual transfer is off', async () => {
    const t = await createTenant('tm2')
    await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBeNull()
  })

  it('is MANUAL for a QR-checked account with manual transfer on', async () => {
    const t = await createTenant('tm3')
    const account = await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
    await enableManual(t.store.id)
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBe('MANUAL')
    expect(await findBankQrReceiver(getDb(), scopeOf(t))).toMatchObject({ accountId: account.id, verification: 'MANUAL' })
  })

  it('prefers AUTO when a live ACTIVE SePay integration is linked, even with manual on', async () => {
    const t = await createTenant('tm4')
    await setupBankQr(t.store)
    await enableManual(t.store.id)
    expect(await storeTransferMode(getDb(), scopeOf(t))).toBe('AUTO')
  })
})
