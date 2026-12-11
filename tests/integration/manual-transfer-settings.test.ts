import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it } from 'vitest'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { getPublicMenu } from '../../server/services/catalog/public-menu'
import { paymentAccountRevision } from '../../server/services/payments/account-revision'
import { confirmAccountQr } from '../../server/services/payments/accounts'
import { updateStore } from '../../server/services/store/settings'
import { resetDb } from '../support/db'
import { createTenant } from '../support/fixtures'
import { createPaymentAccount, ownerCtx } from '../support/payment-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

const manualOf = async (id: string) => (await getDb().select().from(stores).where(eq(stores.id, id)))[0]!.manualTransferEnabled

it('turns manual transfer on when the owner confirms the account QR', async () => {
  const t = await createTenant('ms1')
  const account = await createPaymentAccount(t.store)
  await confirmAccountQr(getDb(), ownerCtx(t), account.id, paymentAccountRevision(account))
  expect(await manualOf(t.store.id)).toBe(true)
})

it('lets the owner switch it off and on again once the account is QR-checked', async () => {
  const t = await createTenant('ms2')
  await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  expect((await updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: false })).manualTransferEnabled).toBe(false)
  expect((await updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: true })).manualTransferEnabled).toBe(true)
})

it('refuses to switch it on without a QR-checked account', async () => {
  const t = await createTenant('ms3')
  await createPaymentAccount(t.store)
  await expect(updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: true })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  expect(await manualOf(t.store.id)).toBe(false)
})

it('offers bank transfer on the public menu for a manual store, not for a QR-checked account with manual off', async () => {
  const t = await createTenant('ms4')
  const account = await createPaymentAccount(t.store)
  expect((await getPublicMenu(getDb(), t.store.slug)).bankQrEnabled).toBe(false)
  await confirmAccountQr(getDb(), ownerCtx(t), account.id, paymentAccountRevision(account))
  expect((await getPublicMenu(getDb(), t.store.slug)).bankQrEnabled).toBe(true)
  await updateStore(getDb(), ownerCtx(t), { manualTransferEnabled: false })
  expect((await getPublicMenu(getDb(), t.store.slug)).bankQrEnabled).toBe(false)
})
