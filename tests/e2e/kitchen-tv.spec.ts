import { expect, test, type Locator, type Page } from '@playwright/test'
import { closeDb } from '../../server/db/client'
import { createOrderItem } from '../support/order-fixtures'
import { seedCodOrder } from './support/flows'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

// TV Full HD (Samsung 32"): only for reading from 2–3 m. Staff work on a phone or tablet.
const TV = { width: 1920, height: 1080 }
const tvLane = (page: Page, name: 'waiting' | 'doing' | 'done') => page.getByTestId(`tv-lane-${name}`)
// Tickets of other pages sit, invisible, in a box used only to measure them.
const shownTickets = (lane: Locator) => lane.locator('article[data-testid^="tv-ticket-"]:not([data-tv-offpage] *)')

async function expectFitsScreen(page: Page) {
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }))
  expect(overflow).toEqual({ x: 0, y: 0 })
}

test('the TV shows the lanes view-only and follows what staff do on the tablet', async ({ page, context }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán TV E2E')
  const order = await seedCodOrder(slug, { status: 'NEW', fulfillmentType: 'PICKUP', notes: 'Khách dị ứng đậu phộng' })
  await createOrderItem(order, { nameSnapshot: 'Bạc xỉu', qty: 1, optionsSnapshotJson: [] })
  const number = String(order.dailyNumber).padStart(4, '0')

  // Tablet: the kitchen screen links to the TV screen.
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.goto('/app/kitchen')
  await expect(page.getByRole('link', { name: /Màn hình TV/ })).toHaveAttribute('href', '/app/kitchen/tv')

  // TV: the short address typed with the remote leads to the TV screen.
  const tv = await context.newPage()
  await tv.setViewportSize(TV)
  await tv.goto('/tv')
  await expect(tv).toHaveURL(/\/app\/kitchen\/tv$/)
  const ticket = tvLane(tv, 'waiting').getByTestId(`tv-ticket-${order.publicCode}`)
  await expect(ticket).toBeVisible()
  await expect(ticket.getByTestId('tv-ticket-number')).toHaveText(number)
  await expect(ticket.getByTestId('tv-ticket-cups')).toHaveText('3 ly')
  await expect(ticket).toContainText('Ghi chú đơn: Khách dị ứng đậu phộng')
  // Readable from across the kitchen: the call number is big.
  const numberHeight = await ticket.getByTestId('tv-ticket-number').evaluate(el => el.getBoundingClientRect().height)
  expect(numberHeight).toBeGreaterThanOrEqual(56)
  // View-only, and nothing to scroll: no buttons, links or boxes, no navigation.
  for (const role of ['button', 'link', 'checkbox', 'tab'] as const) await expect(tv.getByRole(role)).toHaveCount(0)
  await expect(tv.getByTestId('bottom-nav')).toHaveCount(0)
  await expect(tv.getByTestId('sidebar-nav')).toHaveCount(0)
  await expectFitsScreen(tv)

  // Staff start the order on the tablet: the TV moves it to "Đang làm".
  await page.getByTestId(`kitchen-ticket-${order.publicCode}`).getByRole('button', { name: 'Bắt đầu làm' }).click()
  const doing = tvLane(tv, 'doing').getByTestId(`tv-ticket-${order.publicCode}`)
  await expect(doing).toBeVisible({ timeout: 10_000 })
  await expect(doing.getByTestId('tv-ticket-cups')).toHaveText('0/3 ly')

  // A cup ticked on the tablet shows on the TV.
  await page.getByTestId(`kitchen-ticket-${order.publicCode}`).getByRole('checkbox', { name: `Ly ${number}-3, Bạc xỉu, chưa xong` }).click()
  await expect(doing.getByTestId('tv-ticket-cups')).toHaveText('1/3 ly', { timeout: 10_000 })

  // Finished on the tablet: the TV shows the number in "Xong".
  await page.getByTestId(`kitchen-ticket-${order.publicCode}`).getByRole('button', { name: 'Xong cả đơn' }).click()
  await expect(tvLane(tv, 'done').getByTestId(`tv-done-${order.publicCode}`)).toContainText(number, { timeout: 10_000 })
  await expect(tvLane(tv, 'doing').getByTestId('tv-lane-doing-count')).toHaveText('0')
})

test('a lane with more orders than fit on the TV flips through pages, showing every order once', async ({ page }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán TV Trang E2E')
  const codes: string[] = []
  for (let i = 0; i < 14; i++) {
    const order = await seedCodOrder(slug, { status: 'NEW', fulfillmentType: i % 2 ? 'PICKUP' : 'DINE_IN', createdAt: new Date(Date.now() - (30 - i) * 60_000) })
    await createOrderItem(order, { nameSnapshot: 'Trà sữa trân châu', qty: 1, optionsSnapshotJson: ['M', '50%'] })
    codes.push(order.publicCode)
  }
  await page.setViewportSize(TV)
  await page.goto('/app/kitchen/tv')
  const waiting = tvLane(page, 'waiting')
  await expect(page.getByTestId('tv-lane-waiting-count')).toHaveText('14')
  const indicator = page.getByTestId('tv-lane-waiting-page')
  await expect(indicator).toHaveText(/^Trang 1\/\d$/)
  const pageCount = Number((await indicator.textContent())!.trim().split('/')[1])
  expect(pageCount).toBeGreaterThan(1)

  const seen: string[] = []
  for (let p = 1; p <= pageCount; p++) {
    await expect(indicator).toHaveText(`Trang ${p}/${pageCount}`, { timeout: 12_000 })
    // Every ticket on the page is whole: none hangs below the lane.
    const box = (await waiting.boundingBox())!
    const tickets = shownTickets(waiting)
    for (const ticket of await tickets.all()) {
      const t = (await ticket.boundingBox())!
      expect(t.y + t.height).toBeLessThanOrEqual(box.y + box.height + 1)
    }
    seen.push(...await tickets.evaluateAll(els => els.map(el => el.getAttribute('data-testid')!.replace('tv-ticket-', ''))))
  }
  // Every order exactly once across the pages.
  expect(seen).toHaveLength(14)
  expect(new Set(seen)).toEqual(new Set(codes))
  await expectFitsScreen(page)
  // After the last page it starts over.
  await expect(indicator).toHaveText(`Trang 1/${pageCount}`, { timeout: 12_000 })
})
