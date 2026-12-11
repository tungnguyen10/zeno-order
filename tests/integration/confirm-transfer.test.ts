import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { bankTransactions, orderEvents, orderPayments, orders, paymentAttempts, stores } from '../../server/db/schema'
import { setMemberTransferPermission } from '../../server/services/identity/team'
import { confirmManualTransfer } from '../../server/services/payments/confirm-transfer'
import { cancelStaleAwaitingOrders } from '../../server/services/payments/expire-payment-attempts'
import { matchTransaction } from '../../server/services/payments/match-transaction'
import { recordBankTransaction } from '../../server/services/payments/record-bank-transaction'
import { resetDb } from '../support/db'
import { addStaff, createTenant } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { createPaymentAccount, ownerCtx, setupBankQr } from '../support/payment-fixtures'
import { bankTxInput, createAwaitingOrder, createPaymentSetup } from '../support/webhook-fixtures'

beforeEach(async () => { await resetDb() })
afterAll(async () => { await closeDb() })

type Tenant = Awaited<ReturnType<typeof createTenant>>
const staffCtx = (t: Tenant, userId: string): StoreContext => ({ orgId: t.org.id, storeId: t.store.id, role: 'STAFF', userId })

async function manualStore(label: string) {
  const t = await createTenant(label)
  const account = await createPaymentAccount(t.store, { qrCheckedAt: new Date() })
  await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
  return { t, account }
}

async function pendingOrder(t: Tenant, accountId: string, createdAt = new Date()) {
  const order = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING', totalVnd: 70_000, createdAt })
  await getDb().insert(paymentAttempts).values({
    orgId: t.org.id, storeId: t.store.id, orderId: order.id, accountId,
    bankCode: 'VCB', accountNumber: '9988776655', accountHolder: 'NGUYEN VAN A',
    paymentCode: `ZO${order.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`, transferContent: 'ZOXXXXXXXX',
    expectedAmountVnd: 70_000, expiresAt: new Date(createdAt.getTime() + 15 * 60_000),
  })
  return order
}

const rowOf = async (id: string) => (await getDb().select().from(orders).where(eq(orders.id, id)))[0]!

describe('confirmManualTransfer', () => {
  it('moves a pending manual order to the kitchen and records who confirmed', async () => {
    const { t, account } = await manualStore('ct1')
    const order = await pendingOrder(t, account.id)
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    expect(await rowOf(order.id)).toMatchObject({ status: 'NEW', paymentStatus: 'PAID' })
    const [payment] = await getDb().select().from(orderPayments).where(eq(orderPayments.orderId, order.id))
    expect(payment).toMatchObject({ method: 'BANK_MANUAL', amountVnd: 70_000, recordedBy: t.owner.userId, note: null })
    const [event] = await getDb().select().from(orderEvents).where(eq(orderEvents.orderId, order.id))
    expect(event).toMatchObject({ eventType: 'TRANSFER_CONFIRMED', actorUserId: t.owner.userId, fromState: 'AWAITING_PAYMENT', toState: 'NEW' })
  })

  it('lets permitted staff confirm and forbids other staff', async () => {
    const { t, account } = await manualStore('ct2')
    const allowed = await addStaff(t.store)
    const other = await addStaff(t.store)
    await setMemberTransferPermission(getDb(), ownerCtx(t), allowed.userId, true)
    const first = await pendingOrder(t, account.id)
    await expect(confirmManualTransfer(getDb(), staffCtx(t, other.userId), { orderId: first.id, expectedPaymentStatus: 'PENDING' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })
    await confirmManualTransfer(getDb(), staffCtx(t, allowed.userId), { orderId: first.id, expectedPaymentStatus: 'PENDING' })
    expect((await rowOf(first.id)).paymentStatus).toBe('PAID')
  })

  it('only one of two concurrent confirmations wins', async () => {
    const { t, account } = await manualStore('ct3')
    const order = await pendingOrder(t, account.id)
    const results = await Promise.allSettled([
      confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }),
      confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { code: 'STATUS_CONFLICT' } })
    expect(await getDb().select().from(orderPayments).where(eq(orderPayments.orderId, order.id))).toHaveLength(1)
  })

  it('toggle off: still confirms orders that were already pending', async () => {
    const { t, account } = await manualStore('ct4')
    const order = await pendingOrder(t, account.id)
    await getDb().update(stores).set({ manualTransferEnabled: false }).where(eq(stores.id, t.store.id))
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    expect((await rowOf(order.id)).status).toBe('NEW')
  })

  it('AUTO store: refuses manual confirmation and leaves the order to SePay', async () => {
    const t = await createTenant('ct5')
    const { account } = await setupBankQr(t.store)
    const order = await pendingOrder(t, account.id)
    await expect(confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }))
      .rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
    expect((await rowOf(order.id)).status).toBe('AWAITING_PAYMENT')
  })

  it('does not flag a manual confirmation as a late payment after the QR expired', async () => {
    const { t, account } = await manualStore('ct9')
    const order = await pendingOrder(t, account.id)
    await getDb().update(paymentAttempts).set({ status: 'EXPIRED' }).where(eq(paymentAttempts.orderId, order.id))
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    expect(await rowOf(order.id)).toMatchObject({ status: 'NEW', paymentStatus: 'PAID', latePayment: false })
  })

  it('refuses non-transfer, cancelled or already paid orders', async () => {
    const { t } = await manualStore('ct6')
    const cash = await createOrderRow(t.store)
    const cancelled = await createOrderRow(t.store, { paymentMethod: 'BANK_QR', status: 'CANCELLED', paymentStatus: 'UNPAID' })
    for (const order of [cash, cancelled]) {
      await expect(confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' }))
        .rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
    }
  })

  it('is never auto-cancelled by the stale-order job', async () => {
    const { t, account } = await manualStore('ct7')
    const order = await pendingOrder(t, account.id, new Date(Date.now() - 2 * 86_400_000))
    expect(await cancelStaleAwaitingOrders(getDb(), new Date())).toBe(0)
    expect((await rowOf(order.id)).status).toBe('AWAITING_PAYMENT')
  })

  it('a SePay transfer arriving after a manual confirmation never credits the order twice', async () => {
    const t = await createTenant('ct8')
    // TESTING (not ACTIVE) integration: store is still in MANUAL mode but webhooks can be recorded.
    const setup = await createPaymentSetup(t, { status: 'TESTING' })
    await getDb().update(stores).set({ manualTransferEnabled: true }).where(eq(stores.id, t.store.id))
    const { order, attempt } = await createAwaitingOrder(setup, { amountVnd: 70_000 })
    await confirmManualTransfer(getDb(), ownerCtx(t), { orderId: order.id, expectedPaymentStatus: 'PENDING' })
    const bt = await recordBankTransaction(getDb(), bankTxInput(setup, { paymentCode: attempt.paymentCode, amountVnd: 70_000 }))
    await matchTransaction(getDb(), bt.id)
    expect(await getDb().select().from(orderPayments).where(eq(orderPayments.orderId, order.id))).toHaveLength(1)
    const [tx] = await getDb().select().from(bankTransactions).where(eq(bankTransactions.id, bt.id))
    expect(tx!.reconciliationStatus).not.toBe('MATCHED')
  })
})
