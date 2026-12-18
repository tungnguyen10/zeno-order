import { randomInt } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { getDb } from '../../server/db/client'
import { orders } from '../../server/db/schema'
import { deliveryBody, openStore, pickupBody, seedCartJson, seedMenu, teaItem } from '../support/checkout-fixtures'
import { createTenant } from '../support/fixtures'
import { expectNoHorizontalOverflow } from './support/layout'

async function seed(testInfo: TestInfo, opts: { code?: string } = {}) {
  const tenant = await createTenant(`trk${testInfo.project.name === 'mobile-safari' ? 's' : 'c'}`, opts)
  await openStore(tenant.store.id, { deliveryEnabled: true })
  return { store: tenant.store, menu: await seedMenu(tenant.store) }
}

// A distinct client ip per call keeps parallel specs clear of the checkout rate limit.
async function placeOrder(request: APIRequestContext, slug: string, body: unknown) {
  const res = await request.post(`/api/public/stores/${slug}/orders`, {
    data: body,
    headers: { 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { guestToken: string, publicCode: string, orderNumber: string, dailyNumber: number }
}

const callNumber = (order: { dailyNumber: number }) => String(order.dailyNumber).padStart(4, '0')

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as (HTMLElement & { __vue_app__?: unknown }) | null)?.__vue_app__))
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
})

test('shows code, progress, masked contact and totals, and follows status changes', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, deliveryBody(menu))

  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByTestId('order-call-number')).toHaveText(callNumber(created))
  await expect(page.getByTestId('order-number')).toHaveText(created.orderNumber)
  await expect(page.getByTestId('order-status')).toHaveText('Đã gửi quán')
  await expect(page.getByText('Giao hàng · Quận 1')).toBeVisible()
  await expect(page.getByText('Trà sữa trân châu')).toBeVisible()
  await expect(page.getByText('85.000đ').first()).toBeVisible()
  await expect(page.getByText('*******678')).toBeVisible()
  await expect(page.getByText('Trả tiền khi nhận món')).toBeVisible()
  await expect(page.getByText('0912345678')).toHaveCount(0)
  await expect(page.getByText('12 Lê Lợi')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  await getDb().update(orders).set({ status: 'PREPARING' }).where(eq(orders.publicCode, created.publicCode))
  await expect(page.getByTestId('order-status')).toHaveText('Quán đang làm món', { timeout: 12_000 })
  await expect(page.locator('[aria-current="step"]')).toContainText('Đang làm món')

  await getDb().update(orders).set({ status: 'CANCELLED' }).where(eq(orders.publicCode, created.publicCode))
  await expect(page.getByText('Quán đã hủy đơn này')).toBeVisible({ timeout: 12_000 })
  const progress = page.getByRole('list', { name: 'Tiến độ đơn hàng' })
  await expect(progress.getByRole('listitem').last()).toContainText('Đơn đã hủy')
})

test('a store with the longest code shows the full order number at 360px without horizontal scroll', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo, { code: 'HN0001' })
  const created = await placeOrder(request, store.slug, deliveryBody(menu))
  expect(created.orderNumber).toMatch(/^HN0001-\d{6}-\d{4}$/)

  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByTestId('order-call-number')).toHaveText(callNumber(created))
  await expect(page.getByTestId('order-number')).toHaveText(created.orderNumber)
  await expectNoHorizontalOverflow(page)
})

test('a store without a code still takes orders with the plain number', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  expect(created.orderNumber).toMatch(/^\d{6}-\d{4}$/)
  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByTestId('order-number')).toHaveText(created.orderNumber)
})

test('renders customer text as text, and ships no-referrer + noindex headers (Review Focus #2, #3)', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const note = '<img src=x onerror="window.__xss=1">'
  const created = await placeOrder(request, store.slug, pickupBody(menu, { items: [teaItem(menu, { note })] }))

  const response = await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  expect(response!.headers()['referrer-policy']).toBe('no-referrer')
  expect(response!.headers()['x-robots-tag']).toContain('noindex')
  await expect(page.getByText(note, { exact: false })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined()
  expect(await page.locator('img[src="x"]').count()).toBe(0)
})

test('shows the copyable tracking link so the customer can save it', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByLabel('Link theo dõi đơn')).toHaveValue(new RegExp(`/o/${created.guestToken}$`))
  await expect(page.getByRole('link', { name: 'Đặt thêm món' })).toHaveAttribute('href', `/s/${store.slug}`)
})

test('an unknown token shows a friendly empty state instead of an error page', async ({ page }) => {
  await page.goto(`/o/${'a'.repeat(43)}`)
  await waitForHydration(page)
  await expect(page.getByRole('heading', { name: 'Không tìm thấy đơn hàng' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('an initial connection failure offers retry and recovers the order', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  const endpoint = `**/api/public/orders/${created.guestToken}`
  await page.route(endpoint, route => route.abort('failed'))
  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByText('Chưa tải được đơn hàng')).toBeVisible()
  await page.unroute(endpoint)
  await page.getByRole('button', { name: 'Thử lại' }).click()
  await expect(page.getByTestId('order-call-number')).toHaveText(callNumber(created))
  await expect(page.getByTestId('order-number')).toHaveText(created.orderNumber)
  await expect(page.getByText('Chưa tải được đơn hàng')).toHaveCount(0)
})

test('tells the guest when the order is ready: banner, vibration and a new tab title, once', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  await page.addInitScript(() => {
    const calls: unknown[] = []
    ;(window as unknown as { __vibrations: unknown[] }).__vibrations = calls
    Object.defineProperty(navigator, 'vibrate', { value: (pattern: unknown) => { calls.push(pattern); return true }, configurable: true })
  })
  const vibrations = () => page.evaluate(() => (window as unknown as { __vibrations: unknown[] }).__vibrations)

  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await getDb().update(orders).set({ status: 'PREPARING' }).where(eq(orders.publicCode, created.publicCode))
  await expect(page.getByTestId('order-status')).toHaveText('Quán đang làm món', { timeout: 12_000 })
  await expect(page.getByTestId('ready-banner')).toHaveCount(0)

  await getDb().update(orders).set({ status: 'READY' }).where(eq(orders.publicCode, created.publicCode))
  const banner = page.getByTestId('ready-banner')
  await expect(banner).toBeVisible({ timeout: 12_000 })
  await expect(banner).toContainText('Món của bạn đã xong!')
  await expect(banner).toContainText('Mời bạn ra quầy nhận món')
  await expect(banner).toContainText(`Số của bạn: ${callNumber(created)}`)
  await expect(page).toHaveTitle(new RegExp(`🔔 ${callNumber(created)} đã xong`))
  expect(await vibrations()).toEqual([[200, 100, 200]])
  await expectNoHorizontalOverflow(page)

  // Another poll while still READY must not buzz again.
  await page.waitForTimeout(5_000)
  expect(await vibrations()).toHaveLength(1)

  await getDb().update(orders).set({ status: 'COMPLETED', paymentStatus: 'PAID' }).where(eq(orders.publicCode, created.publicCode))
  await expect(page.getByTestId('ready-banner')).toHaveCount(0, { timeout: 12_000 })
  await expect(page).toHaveTitle(/Theo dõi đơn hàng/)
})

test('opening the link after the order is ready shows the banner without buzzing', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  await getDb().update(orders).set({ status: 'READY' }).where(eq(orders.publicCode, created.publicCode))
  await page.addInitScript(() => {
    ;(window as unknown as { __vibrations: unknown[] }).__vibrations = []
    Object.defineProperty(navigator, 'vibrate', { value: (pattern: unknown) => { (window as unknown as { __vibrations: unknown[] }).__vibrations.push(pattern); return true }, configurable: true })
  })
  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByTestId('ready-banner')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __vibrations: unknown[] }).__vibrations)).toEqual([])
})

test('"Sửa đơn": cancels the order, then the menu reopens checkout with the same items; the kitchen starting removes the buttons', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  const rowOf = async () => (await getDb().select().from(orders).where(eq(orders.publicCode, created.publicCode)))[0]!

  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByRole('button', { name: 'Sửa đơn' })).toBeVisible()
  await page.getByRole('button', { name: 'Sửa đơn' }).click()
  await expect(page.getByRole('dialog')).toContainText(`Sửa đơn ${callNumber(created)}?`)
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Hủy và sửa đơn' }).click()

  await expect(page).toHaveURL(new RegExp(`/s/${store.slug}`))
  await expect(page.getByRole('dialog')).toContainText('Trà sữa trân châu')
  expect((await rowOf()).status).toBe('CANCELLED')

  // The kitchen starts a second order: the guest can no longer edit or cancel it.
  const second = await placeOrder(request, store.slug, pickupBody(menu))
  await page.goto(`/o/${second.guestToken}`)
  await waitForHydration(page)
  await expect(page.getByRole('button', { name: 'Hủy đơn' })).toBeVisible()
  await getDb().update(orders).set({ status: 'PREPARING' }).where(eq(orders.publicCode, second.publicCode))
  await expect(page.getByRole('button', { name: 'Hủy đơn' })).toHaveCount(0, { timeout: 12_000 })
  await expect(page.getByRole('button', { name: 'Sửa đơn' })).toHaveCount(0)
})

test('"Hủy đơn": confirms first, then the order is cancelled and cannot be cancelled again', async ({ page, request }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  const created = await placeOrder(request, store.slug, pickupBody(menu))
  await page.goto(`/o/${created.guestToken}`)
  await waitForHydration(page)
  await page.getByRole('button', { name: 'Hủy đơn' }).click()
  await page.getByRole('button', { name: 'Giữ đơn' }).click()
  expect((await getDb().select().from(orders).where(eq(orders.publicCode, created.publicCode)))[0]!.status).toBe('NEW')

  await page.getByRole('button', { name: 'Hủy đơn' }).click()
  await page.getByRole('button', { name: 'Xác nhận hủy' }).click()
  await expect(page.getByText('Quán đã hủy đơn này')).toBeVisible({ timeout: 12_000 })
  await expect(page.getByRole('button', { name: 'Hủy đơn' })).toHaveCount(0)
  expect((await getDb().select().from(orders).where(eq(orders.publicCode, created.publicCode)))[0]!.status).toBe('CANCELLED')

  const again = await request.post(`/api/public/orders/${created.guestToken}/cancel`, { data: { expectedStatus: 'NEW' } })
  expect(again.status()).toBe(409)
})

test('dine-in "Sửa đơn": the table is kept, the new order replaces the cancelled one', async ({ page }, testInfo) => {
  const { store, menu } = await seed(testInfo)
  await page.goto(`/s/${store.slug}?t=${menu.table.token}`)
  await waitForHydration(page)
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [`zeno:cart:${store.slug}`, seedCartJson(menu)])
  await page.reload()
  await page.getByTestId('cart-bar').click()
  await expect(page.getByRole('radio', { name: 'Tại bàn · Bàn 05' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: /^Đặt món/ }).click()
  await expect(page).toHaveURL(/\/o\/[\w-]{43}$/)
  await waitForHydration(page)

  await page.getByRole('button', { name: 'Sửa đơn' }).click()
  await page.getByRole('button', { name: 'Hủy và sửa đơn' }).click()

  // Back on the menu of the same table: checkout is open again, still "Tại bàn", with the cancelled order's items.
  await expect(page).toHaveURL(new RegExp(`/s/${store.slug}\\?t=`))
  const checkout = page.getByRole('dialog')
  await expect(checkout).toContainText('Trà sữa trân châu')
  await expect(page.getByRole('radio', { name: 'Tại bàn · Bàn 05' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: /^Đặt món/ }).click()
  await expect(page).toHaveURL(/\/o\/[\w-]{43}$/)
  await expect(page.getByText('Bàn 05')).toBeVisible()

  const rows = await getDb().select().from(orders).where(eq(orders.storeId, store.id)).orderBy(orders.createdAt)
  expect(rows.map(row => row.status)).toEqual(['CANCELLED', 'NEW'])
  expect(rows.map(row => row.tableId)).toEqual([menu.table.id, menu.table.id])
  expect(rows[1]!.fulfillmentType).toBe('DINE_IN')
})

