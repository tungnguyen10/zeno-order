import { expect, test } from '@playwright/test'
import { and, eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, stores } from '../../server/db/schema'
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

  await expect(async () => {
    await guest.getByTestId('request-CALL_STAFF').click()
    await expect(guest.getByTestId('request-CALL_STAFF')).toHaveText(/Đã gọi/, { timeout: 2000 })
  }).toPass()
  await expect(guest.getByTestId('request-CALL_STAFF')).toBeDisabled()
  await guest.getByTestId('request-BILL').click()
  await expect(guest.getByTestId('request-BILL')).toHaveText(/Đã xin hoá đơn/)

  // Staff: the requests stay on top of the orders board until someone presses "Xong".
  await page.reload()
  await expect(page.getByTestId('table-request-CALL_STAFF')).toContainText('Bàn 05 gọi nhân viên')
  await expect(page.getByTestId('table-request-BILL')).toContainText('Bàn 05 xin thanh toán')
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Xong: Bàn 05 gọi nhân viên' }).click()
  await expect(page.getByTestId('table-request-CALL_STAFF')).toHaveCount(0)

  // The kitchen screen shows what is still open.
  await page.goto('/app/kitchen')
  await expect(page.getByTestId('table-request-BILL')).toBeVisible()
  await page.getByRole('button', { name: 'Xong: Bàn 05 xin thanh toán' }).click()
  await expect(page.getByTestId('table-requests')).toHaveCount(0)

  // The guest can call again once staff handled it.
  await expect(guest.getByTestId('request-CALL_STAFF')).toHaveText(/Gọi nhân viên/, { timeout: 10_000 })
  await expect(guest.getByTestId('request-CALL_STAFF')).toBeEnabled()
  const done = await getDb().select().from(orderEvents).where(and(eq(orderEvents.orderId, order.id), eq(orderEvents.eventType, 'TABLE_REQUEST_DONE')))
  expect(done).toHaveLength(2)
  await guestContext.close()
})
