import { expect, test } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { openStore, seedCartJson, seedMenu } from '../support/checkout-fixtures'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

test('owner confirms a manual transfer after the customer reports it', async ({ page, browser }, testInfo) => {
  const { slug } = await signUpAndOnboard(page, testInfo, 'Trà Sữa Thủ Công')

  await page.goto('/app/settings')
  await page.getByRole('tab', { name: 'Thanh toán' }).click()
  await page.getByRole('combobox', { name: 'Ngân hàng' }).click()
  await page.getByRole('option', { name: /ACB/ }).click()
  await page.getByLabel('Số tài khoản', { exact: true }).fill('1122334455')
  await page.getByLabel('Tên chủ tài khoản').fill('NGUYEN VAN B')
  await page.getByRole('button', { name: 'Kiểm tra' }).click()
  await page.getByRole('button', { name: 'Đúng tên, xác nhận' }).click()
  await expect(page.getByText('Đang nhận chuyển khoản · xác nhận tay')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Nhận chuyển khoản, tôi tự xác nhận' })).toBeChecked()

  const [store] = await getDb().select().from(stores).where(eq(stores.slug, slug))
  await openStore(store!.id)
  const menu = await seedMenu({ id: store!.id, orgId: store!.orgId })

  const customerContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL })
  const customer = await customerContext.newPage()
  await customer.goto(`/s/${slug}`)
  await customer.evaluate(([key, value]) => localStorage.setItem(key!, value!), [`zeno:cart:${slug}`, seedCartJson(menu)])
  await customer.reload()
  await customer.getByTestId('cart-bar').click()
  await customer.getByLabel('Tên của bạn').fill('Khách thủ công')
  await customer.getByLabel('Số điện thoại').fill('0912345678')
  await customer.getByRole('radio', { name: /Chuyển khoản/ }).click()
  await customer.getByRole('button', { name: /^Đặt món/ }).click()
  await expect(customer).toHaveURL(/\/o\/[\w-]{43}$/)
  await expect(customer.getByText('Quán sẽ xác nhận khi nhận được tiền')).toBeVisible()
  await customer.getByRole('button', { name: 'Tôi đã chuyển khoản' }).click()
  await expect(customer.getByText('Đã báo quán, vui lòng chờ xác nhận')).toBeVisible()

  await page.goto('/app/orders')
  await page.getByRole('tab', { name: /Chờ thanh toán/ }).click()
  const card = page.locator('article[data-testid^="order-card-"]').filter({ hasText: 'Khách thủ công' })
  await expect(card.getByText('Khách báo đã chuyển')).toBeVisible()
  await card.getByRole('button', { name: 'Đã nhận tiền' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Đã nhận tiền' }).click()

  await page.getByRole('tab', { name: /^Mới/ }).click()
  await expect(page.locator('article[data-testid^="order-card-"]').filter({ hasText: 'Khách thủ công' })).toBeVisible()

  await expect(customer.getByText('Đã thanh toán').first()).toBeVisible({ timeout: 15_000 })
  await customerContext.close()
})
