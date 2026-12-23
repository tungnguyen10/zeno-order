import { randomInt } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { asc, eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { orderEvents, orders, stores } from '../../server/db/schema'
import { addDays, toVnDate } from '../../shared/vn-date'
import { openStore, pickupBody, seedCartJson, seedMenu } from '../support/checkout-fixtures'
import { seedCodOrder } from './support/flows'
import { expectNoHorizontalOverflow } from './support/layout'
import { E2E_STORE_CODE, signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

async function shopOf(slug: string) {
  const [store] = await getDb().select().from(stores).where(eq(stores.slug, slug))
  await openStore(store!.id)
  return { store: store!, menu: await seedMenu(store!) }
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

/** Every number sits inside its own card: none spills over the card's edge onto the next one. */
async function expectNumbersFit(page: Page) {
  const spills = await page.locator('article[data-testid^="call-"]').evaluateAll(cards => cards.flatMap((card) => {
    const box = card.getBoundingClientRect()
    const number = card.querySelector('.font-mono')!.getBoundingClientRect()
    return number.left < box.left || number.right > box.right ? [card.getAttribute('data-testid')] : []
  }))
  expect(spills).toEqual([])
}
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)

test('call screen: a pickup number moves from "Đang làm" to "Mời nhận món", is recalled from Orders, and leaves once handed over', async ({ page, context, request }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Gọi Số E2E')
  const { menu } = await shopOf(slug)
  const created = await placeOrder(request, slug, pickupBody(menu))
  const number = callNumber(created)
  const card = page.getByTestId(`order-card-${created.publicCode}`)

  // The call screen runs on another device (here: another tab of the same staff session); speech is recorded, not played.
  const screen = await context.newPage()
  await screen.setViewportSize({ width: 360, height: 740 })
  await screen.addInitScript(() => {
    const w = window as unknown as { __spoken: string[] }
    w.__spoken = []
    // On the prototype: WebKit hands out a new `speechSynthesis` object after the init script, which drops an
    // instance-level stub (the app then reaches the real `speak`).
    SpeechSynthesis.prototype.speak = function (utterance: SpeechSynthesisUtterance) {
      w.__spoken.push(utterance.text)
    }
  })
  await screen.goto('/app/call')
  await expect(screen.getByRole('heading', { level: 1, name: 'Gọi số' })).toBeVisible()
  await expect(screen.getByText('Chưa có số nào')).toBeVisible()
  await screen.getByRole('button', { name: 'Đọc số tắt' }).click()
  await expect(screen.getByRole('button', { name: 'Đọc số bật' })).toHaveAttribute('aria-pressed', 'true')

  await page.goto('/app/orders')
  await card.getByRole('button', { name: 'Bắt đầu làm' }).click()
  await expect(screen.getByTestId(`call-preparing-${number}`)).toBeVisible({ timeout: 10_000 })

  await page.getByRole('tab', { name: /^Đang làm/ }).click()
  await card.getByRole('button', { name: 'Đã xong' }).click()
  await expect(screen.getByTestId(`call-ready-${number}`)).toBeVisible({ timeout: 10_000 })
  await expect(screen.getByTestId(`call-preparing-${number}`)).toHaveCount(0)
  await expect(screen.getByTestId(`call-ready-${number}`)).toContainText('Vừa xong')
  await expect.poll(() => spoken(screen)).toEqual(['Mời số không không không một nhận món'])
  // View-only: the number itself cannot be acted on from the call screen.
  await expect(screen.getByTestId(`call-ready-${number}`).getByRole('button')).toHaveCount(0)
  await expectNoHorizontalOverflow(screen)

  await page.getByRole('tab', { name: /^Sẵn sàng/ }).click()
  await card.getByRole('button', { name: `Gọi lại số ${number}` }).click()
  await expect(page.getByText(`Đã gọi ${number}`, { exact: true })).toBeVisible()
  await expect.poll(() => spoken(screen), { timeout: 10_000 }).toHaveLength(2)
  const [row] = await getDb().select({ lastCalledAt: orders.lastCalledAt }).from(orders).where(eq(orders.publicCode, created.publicCode))
  expect(row!.lastCalledAt).not.toBeNull()

  await card.getByRole('button', { name: /Khách đã nhận$/ }).click()
  await expect(screen.getByTestId(`call-ready-${number}`)).toHaveCount(0, { timeout: 10_000 })
  await expect(screen.getByText('Chưa có số nào')).toBeVisible()
})

test('call screen warns in words when a ready number has waited 10 minutes, and fits 360px to tablet', async ({ page }, testInfo) => {
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Chờ Lâu E2E')
  const late = await seedCodOrder(slug, { status: 'READY', fulfillmentType: 'PICKUP' })
  await getDb().insert(orderEvents).values({
    orgId: late.orgId,
    storeId: late.storeId,
    orderId: late.id,
    eventType: 'STATUS_CHANGED',
    fromState: 'PREPARING',
    toState: 'READY',
    createdAt: new Date(Date.now() - 12 * 60_000),
  })
  const fresh = await seedCodOrder(slug, { status: 'PREPARING', fulfillmentType: 'PICKUP' })
  for (let i = 0; i < 6; i++) await seedCodOrder(slug, { status: 'PREPARING', fulfillmentType: 'PICKUP' })
  await seedCodOrder(slug, { status: 'READY', fulfillmentType: 'DINE_IN' })
  // Đặt ngay trước nửa đêm (số của ngày hôm qua), xong sau nửa đêm: vẫn phải được gọi.
  const yesterday = addDays(toVnDate(new Date()), -1)
  const beforeMidnight = await seedCodOrder(slug, {
    status: 'READY', fulfillmentType: 'PICKUP', orderDate: yesterday, dailyNumber: 87, orderNumber: `${yesterday.slice(2).replaceAll('-', '')}-0087`,
    createdAt: new Date(Date.now() - 7 * 60_000),
  })
  // Đơn mang đi bỏ quên từ hôm kia: không lên màn nữa.
  const twoDaysAgo = addDays(yesterday, -1)
  await seedCodOrder(slug, {
    status: 'READY', fulfillmentType: 'PICKUP', orderDate: twoDaysAgo, dailyNumber: 5, orderNumber: `${twoDaysAgo.slice(2).replaceAll('-', '')}-0005`,
    createdAt: new Date(Date.now() - 2 * 24 * 3_600_000),
  })

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/app/call')
  const lateCard = page.getByTestId(`call-ready-${callNumber(late)}`)
  await expect(lateCard).toHaveAttribute('data-late', 'true')
  await expect(lateCard).toContainText('Chờ lâu · Xong 12 phút trước')
  await expect(page.getByTestId(`call-preparing-${callNumber(fresh)}`)).toBeVisible()
  await expect(page.getByTestId(`call-ready-${callNumber(beforeMidnight)}`)).toBeVisible()
  // Dine-in orders are served at the table: never on the call screen. Neither is a pickup order forgotten for days.
  await expect(page.getByTestId(/^call-(ready|preparing)-/)).toHaveCount(9)
  await expectNumbersFit(page)

  // 360px: "Mời nhận món" stacks above "Đang làm".
  const readyHeading = (await page.getByRole('heading', { level: 2, name: /^Mời nhận món/ }).boundingBox())!
  const preparingHeading = (await page.getByRole('heading', { level: 2, name: /^Đang làm/ }).boundingBox())!
  expect(readyHeading.y).toBeLessThan(preparingHeading.y)
  await expectNoHorizontalOverflow(page)

  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(page.getByTestId('sidebar-nav').getByRole('link', { name: 'Gọi số' })).toHaveAttribute('aria-current', 'page')
  await expectNoHorizontalOverflow(page)
  // Tablets with the sidebar, then a wide screen: the two columns are much narrower than the page.
  for (const width of [768, 1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await expectNumbersFit(page)
  }
})

test('order history: "Sửa đơn" keeps the guest, search by phone digits or name finds every order, the customer card counts live orders', async ({ page, browser }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Lịch Sử E2E')
  const { store, menu } = await shopOf(slug)

  // The guest orders on their own phone, then edits the order: the menu reopens checkout with their name and phone kept.
  const guestContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL, viewport: { width: 360, height: 740 } })
  const guest = await guestContext.newPage()
  await guest.goto(`/s/${slug}`)
  await guest.evaluate(([key, value]) => localStorage.setItem(key!, value!), [`zeno:cart:${slug}`, seedCartJson(menu)])
  await guest.reload()
  await guest.getByTestId('cart-bar').click()
  await guest.getByLabel('Tên của bạn').fill('Nguyễn Văn Hùng')
  await guest.getByLabel('Số điện thoại').fill('0912 345 678')
  await guest.getByRole('button', { name: /^Đặt món/ }).click()
  await expect(guest).toHaveURL(/\/o\/[\w-]{43}$/)
  await guest.getByRole('button', { name: 'Sửa đơn' }).click()
  await guest.getByRole('button', { name: 'Hủy và sửa đơn' }).click()
  await expect(guest.getByRole('dialog')).toContainText('Trà sữa trân châu')
  await expect(guest.getByLabel('Tên của bạn')).toHaveValue('Nguyễn Văn Hùng')
  await expect(guest.getByLabel('Số điện thoại')).not.toHaveValue('')
  await guest.getByRole('button', { name: /^Đặt món/ }).click()
  await expect(guest).toHaveURL(/\/o\/[\w-]{43}$/)
  await guestContext.close()

  // A later visit with the same phone, written differently.
  await placeOrder(page.request, slug, pickupBody(menu, { customer: { name: 'Nguyễn Văn Hùng', phone: '+84 912 345 678' } }))

  const rows = await getDb().select().from(orders).where(eq(orders.storeId, store.id)).orderBy(asc(orders.dailyNumber))
  expect(rows.map(r => r.status)).toEqual(['CANCELLED', 'NEW', 'NEW'])
  expect(new Set(rows.map(r => r.customerId)).size).toBe(1)
  const [edited, , latest] = rows

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/app/orders')
  const search = page.getByLabel('Tìm đơn theo số đơn, số gọi, SĐT hoặc tên khách')
  const results = page.getByTestId('search-results')

  await search.fill('5678')
  await expect(results.getByRole('button')).toHaveCount(3)
  await expect(page.getByTestId(`search-result-${edited!.orderNumber}`)).toContainText('ĐÃ HỦY · Khách sửa đơn')
  await expectNoHorizontalOverflow(page)

  await search.fill('van hung')
  await expect(results.getByRole('button')).toHaveCount(3)

  // Cửa hàng tạo qua onboarding có mã: số đầy đủ mang mã, tìm được cả khi gõ thường và cách bằng dấu cách.
  expect(latest!.orderNumber).toMatch(new RegExp(`^${E2E_STORE_CODE}-\\d{6}-\\d{4}$`))
  await search.fill(latest!.orderNumber.toLowerCase().replaceAll('-', ' '))
  await expect(results.getByRole('button')).toHaveCount(1)
  await expect(page.getByTestId(`search-result-${latest!.orderNumber}`)).toBeVisible()
  // Dạng không mã vẫn tìm ra đơn mang mã (khớp ngày + số trong cửa hàng).
  await search.fill(latest!.orderNumber.slice(E2E_STORE_CODE.length + 1))
  await expect(results.getByRole('button')).toHaveCount(1)
  await expectNoHorizontalOverflow(page)

  await page.getByTestId(`search-result-${latest!.orderNumber}`).click()
  const customer = page.getByRole('dialog').getByTestId('customer-card')
  await expect(customer).toContainText('Khách quen · Nguyễn Văn Hùng')
  await expect(customer).toContainText('2 đơn')
  await expectNoHorizontalOverflow(page)
})
