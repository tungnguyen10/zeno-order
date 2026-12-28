import { expect, test } from '@playwright/test'
import { and, eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orderPayments, orders, stores } from '../../server/db/schema'
import { generateToken, hashToken } from '../../server/utils/tokens'
import { createTable } from '../support/fixtures'
import { seedCodOrder } from './support/flows'
import { expectNoHorizontalOverflow } from './support/layout'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

test('a guest at a table calls staff and asks for the bill; staff see both and clear them', async ({ page, browser }, testInfo) => {
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Gọi Bàn')
  const [store] = await getDb().select().from(stores).where(eq(stores.slug, slug))
  const { table } = await createTable({ id: store!.id, orgId: store!.orgId }, '05')
  const token = generateToken()
  const order = await seedCodOrder(slug, { fulfillmentType: 'DINE_IN', tableId: table.id, tableLabel: table.displayName, guestTokenHash: hashToken(token), status: 'PREPARING' })

  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await guestContext.newPage()
  await guest.goto(`/o/${token}`)
  await guest.waitForLoadState('networkidle')
  await expect(guest.getByTestId('tracking-table')).toHaveText('Bàn 05')
  await expect(guest.getByRole('link', { name: 'Gọi thêm món' })).toBeVisible()
  await expect(guest.getByText(/không tự sửa được nữa/)).toBeVisible()
  await expectNoHorizontalOverflow(guest)

  // Retried in case the first tap lands before hydration. Tap only while the button takes taps: the send plus
  // the refresh behind it can outlast one try against a real database, and a sent request then disables the
  // button for good, so a blind second tap would wait on it forever.
  const callStaff = guest.getByTestId('request-CALL_STAFF')
  await expect(async () => {
    if (await callStaff.isEnabled()) await callStaff.click()
    await expect(callStaff).toHaveText(/Đã gọi/, { timeout: 5_000 })
  }).toPass()
  await expect(callStaff).toBeDisabled()
  // A poll can show "Đã gọi" before the send's own refresh is back; the page takes one request at a time.
  await expect(callStaff).not.toHaveAttribute('aria-busy', 'true')
  await guest.getByTestId('request-BILL').click()
  await expect(guest.getByTestId('request-BILL')).toHaveText(/Đã xin hoá đơn/)

  // Staff: the requests stay on top of the orders board until someone presses "Xong".
  await page.reload()
  await expect(page.getByTestId('table-request-CALL_STAFF')).toContainText('Bàn 05 gọi nhân viên')
  await expect(page.getByTestId('table-request-BILL')).toContainText('Bàn 05 xin thanh toán')
  await expectNoHorizontalOverflow(page)
  // "Xong" hides the request at once and saves behind it: wait for the save before moving on, or leaving the
  // page cancels it on its way to a real database.
  const doneSaved = () => page.waitForResponse(res => res.request().method() === 'POST' && /\/table-requests\/[^/]+\/done$/.test(res.url()))
  const staffDone = doneSaved()
  await page.getByRole('button', { name: 'Xong: Bàn 05 gọi nhân viên' }).click()
  await expect(page.getByTestId('table-request-CALL_STAFF')).toHaveCount(0)
  expect((await staffDone).ok()).toBe(true)

  // The kitchen screen shows what is still open.
  await page.goto('/app/kitchen')
  await expect(page.getByTestId('table-request-BILL')).toBeVisible()
  const billDone = doneSaved()
  await page.getByRole('button', { name: 'Xong: Bàn 05 xin thanh toán' }).click()
  await expect(page.getByTestId('table-requests')).toHaveCount(0)
  expect((await billDone).ok()).toBe(true)

  // The guest can call again once staff handled it.
  await expect(guest.getByTestId('request-CALL_STAFF')).toHaveText(/Gọi nhân viên/, { timeout: 10_000 })
  await expect(guest.getByTestId('request-CALL_STAFF')).toBeEnabled()
  const done = await getDb().select().from(orderEvents).where(and(eq(orderEvents.orderId, order.id), eq(orderEvents.eventType, 'TABLE_REQUEST_DONE')))
  expect(done).toHaveLength(2)
  await guestContext.close()
})

test('a table that asks for the bill is paid in one go, every order of the table at once', async ({ page }, testInfo) => {
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Thu Cả Bàn')
  const [store] = await getDb().select().from(stores).where(eq(stores.slug, slug))
  const { table } = await createTable({ id: store!.id, orgId: store!.orgId }, '07')
  const token = generateToken()
  const seat = { fulfillmentType: 'DINE_IN' as const, tableId: table.id, tableLabel: table.displayName, customerName: null, customerPhone: null }
  const first = await seedCodOrder(slug, { ...seat, guestTokenHash: hashToken(token), status: 'COMPLETED', totalVnd: 60_000 })
  const extra = await seedCodOrder(slug, { ...seat, status: 'READY', totalVnd: 35_000 })
  await getDb().insert(orderEvents).values({ orgId: store!.orgId, storeId: store!.id, orderId: first.id, eventType: 'TABLE_REQUEST', metadata: { kind: 'BILL' } })

  await page.goto('/app/orders')
  await expect(page.getByTestId('table-request-BILL')).toContainText('Bàn 07 xin thanh toán')
  await page.getByRole('button', { name: 'Thu tiền Bàn 07' }).click()
  await expect(page.getByTestId(`table-bill-${first.publicCode}`)).toBeVisible()
  await expect(page.getByTestId(`table-bill-${extra.publicCode}`)).toBeVisible()
  await expect(page.getByTestId('table-bill-total')).toHaveText('95.000đ')
  await page.getByTestId('table-bill-collect').click()
  await expect(page.getByText('Đã thu 95.000đ', { exact: true })).toBeVisible()
  await expect(page.getByTestId('table-requests')).toHaveCount(0)

  const paid = await getDb().select().from(orders).where(eq(orders.tableId, table.id))
  expect(paid.map(order => order.paymentStatus)).toEqual(['PAID', 'PAID'])
  expect(await getDb().select().from(orderPayments).where(eq(orderPayments.storeId, store!.id))).toHaveLength(2)
})
