import { expect, test, type Page } from '@playwright/test'
import { closeDb } from '../../server/db/client'
import { createOrderItem } from '../support/order-fixtures'
import { seedCodOrder } from './support/flows'
import { expectNoHorizontalOverflow } from './support/layout'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

test('kitchen screen fits 360px, is reachable from Orders, and keeps the bottom nav at five items', async ({ page }, testInfo) => {
  await signUpAndOnboard(page, testInfo, 'Quán Bếp E2E')

  // Mobile entry point: a button on the Orders header, since the bottom nav is already full.
  await page.getByRole('link', { name: 'Màn hình bếp' }).click()
  await expect(page).toHaveURL(/\/app\/kitchen$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Bếp' })).toBeVisible()
  await expect(page.getByText('Bếp đang trống')).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const bottomNav = page.getByTestId('bottom-nav')
  await expect(bottomNav.getByRole('listitem')).toHaveCount(5)
  await expect(bottomNav.getByRole('link', { name: 'Bếp' })).toHaveCount(0)

  // The sold-out sheet opens and fits the screen.
  await page.getByRole('button', { name: 'Hết món' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByLabel('Tìm món')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.keyboard.press('Escape')

  // Tablet/desktop: the sidebar carries the "Bếp" entry.
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(page.getByTestId('sidebar-nav').getByRole('link', { name: 'Bếp' })).toHaveAttribute('aria-current', 'page')
  await expectNoHorizontalOverflow(page)
})

// Phone, iPad (portrait / landscape) and Galaxy Tab sizes, with the sidebar: [name, width, height, lanes side by side]
// 1 = one lane at a time picked with tabs; 2 = "Chờ làm" | "Đang làm" with the "Xong" strip above; 3 = all three lanes.
const SCREENS = [
  ['phone', 360, 740, 1],
  ['iPad portrait', 768, 1024, 1],
  ['iPad Air portrait', 820, 1180, 2],
  ['iPad landscape', 1024, 768, 2],
  ['iPad Air landscape', 1180, 820, 3],
  ['Galaxy Tab landscape', 1280, 800, 3],
] as const

const lane = (page: Page, name: 'waiting' | 'doing' | 'done') => page.getByTestId(`kitchen-lane-${name}`)
const visibleTicket = (page: Page) => page.locator('[data-testid^="kitchen-ticket-"]:visible').first()

test('kitchen lays out in lanes for phones and tablets: tabs on a phone, two lanes on a tablet, three when wide', async ({ page }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tablet E2E')
  await seedCodOrder(slug, { status: 'PREPARING', fulfillmentType: 'DINE_IN', createdAt: new Date(Date.now() - 12 * 60_000), notes: 'Khách dị ứng đậu phộng' })
  for (const fulfillmentType of ['PICKUP', 'DINE_IN', 'DELIVERY', 'PICKUP'] as const) await seedCodOrder(slug, { status: 'NEW', fulfillmentType })
  await seedCodOrder(slug, { status: 'READY', fulfillmentType: 'PICKUP', createdAt: new Date(Date.now() - 20 * 60_000) })
  await page.goto('/app/kitchen')
  await expect(page.getByTestId(/^kitchen-ticket-/)).toHaveCount(5)
  await expect(page.getByTestId(/^kitchen-done-/)).toHaveCount(1)

  for (const [name, width, height, lanes] of SCREENS) {
    await test.step(`${name} ${width}×${height}`, async () => {
      await page.setViewportSize({ width, height })
      await expectNoHorizontalOverflow(page)
      const tabs = page.getByRole('tab', { name: /^Chờ làm/ })
      if (lanes === 1) {
        await expect(tabs).toBeVisible()
        await expect(lane(page, 'waiting')).toBeVisible()
        await expect(lane(page, 'doing')).toBeHidden()
        await expect(lane(page, 'done')).toBeHidden()
      }
      else {
        await expect(tabs).toBeHidden()
        const waiting = (await lane(page, 'waiting').boundingBox())!
        const doing = (await lane(page, 'doing').boundingBox())!
        const done = (await lane(page, 'done').boundingBox())!
        expect(doing.x, `${name}: "Đang làm" beside "Chờ làm"`).toBeGreaterThan(waiting.x + waiting.width - 1)
        expect(Math.abs(doing.y - waiting.y)).toBeLessThan(2)
        if (lanes === 2) expect(done.y + done.height, `${name}: "Xong" strip above`).toBeLessThanOrEqual(waiting.y)
        else expect(done.x, `${name}: "Xong" as third lane`).toBeGreaterThan(doing.x + doing.width - 1)
      }

      // "Cần làm" stays above the lanes.
      const summary = (await page.getByRole('heading', { name: 'Cần làm' }).boundingBox())!
      expect(summary.y).toBeLessThan((await lane(page, 'waiting').boundingBox())!.y)

      // Phones: the header buttons shrink to icons and stay on one row.
      const header = page.locator('header').filter({ has: page.getByRole('heading', { level: 1, name: 'Bếp' }) })
      const tops = await header.getByRole('button').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)))
      if (width <= 400) expect(new Set(tops).size, `${name}: header buttons on one row`).toBe(1)

      // Staff tap with wet or gloved hands: the action buttons keep a generous target on every screen.
      const start = page.getByRole('button', { name: 'Bắt đầu làm' }).first()
      expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      // Wait badge and code must never be clipped by the card.
      const ticket = visibleTicket(page)
      const card = (await ticket.boundingBox())!
      const badge = (await ticket.getByText(/^(Chờ \d+ phút|Vừa nhận)$/).boundingBox())!
      expect(badge.x + badge.width, `${name}: badge inside card`).toBeLessThanOrEqual(card.x + card.width)
    })
  }
})

test('full screen hides the navigation so the lanes get wider, and brings it back', async ({ page }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Toàn Màn Hình')
  for (const fulfillmentType of ['PICKUP', 'DINE_IN', 'DELIVERY', 'PICKUP', 'DINE_IN', 'PICKUP'] as const) await seedCodOrder(slug, { status: 'NEW', fulfillmentType })
  // Real full screen would stop Playwright from resizing the window; record the request instead.
  await page.addInitScript(() => {
    ;(window as unknown as { fullscreenRequests: number }).fullscreenRequests = 0
    Element.prototype.requestFullscreen = async () => { (window as unknown as { fullscreenRequests: number }).fullscreenRequests++ }
  })
  await page.goto('/app/kitchen')
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByTestId(/^kitchen-ticket-/)).toHaveCount(6)
  await expect(page.getByTestId('sidebar-nav')).toBeVisible()
  const laneWidth = async () => Math.round((await lane(page, 'waiting').boundingBox())!.width)
  const normalWidth = await laneWidth()

  await page.getByRole('button', { name: 'Toàn màn hình' }).click()
  await expect(page.getByTestId('sidebar-nav')).toHaveCount(0)
  await expect(page.getByTestId('bottom-nav')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { fullscreenRequests: number }).fullscreenRequests)).toBe(1)
  await expectNoHorizontalOverflow(page)
  await expect.poll(laneWidth).toBeGreaterThan(normalWidth)

  // The way back is always on screen, and the title is still the page's only h1.
  await expect(page.getByRole('heading', { level: 1, name: 'Bếp' })).toBeVisible()
  await page.getByRole('button', { name: 'Thoát toàn màn hình' }).click()
  await expect(page.getByTestId('sidebar-nav')).toBeVisible()
  await expect.poll(laneWidth).toBe(normalWidth)

  // Leaving the page while in full screen restores the app chrome everywhere else.
  await page.getByRole('button', { name: 'Toàn màn hình' }).click()
  await page.goto('/app/orders')
  await expect(page.getByTestId('sidebar-nav')).toBeVisible()
})

test('dark mode keeps the kitchen readable on a tablet: nothing clipped or overflowing', async ({ page }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tối E2E')
  await seedCodOrder(slug, { status: 'PREPARING', fulfillmentType: 'DINE_IN', createdAt: new Date(Date.now() - 12 * 60_000), notes: 'Khách dị ứng đậu phộng' })
  await seedCodOrder(slug, { status: 'NEW', fulfillmentType: 'PICKUP' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/app/kitchen')
  await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/)
  for (const [width, height] of [[768, 1024], [1024, 768], [1280, 800]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.getByTestId(/^kitchen-ticket-/)).toHaveCount(2)
    await expectNoHorizontalOverflow(page)
    const ticket = visibleTicket(page)
    const card = (await ticket.boundingBox())!
    const badge = (await ticket.getByText(/^(Chờ \d+ phút|Vừa nhận)$/).boundingBox())!
    expect(badge.x + badge.width).toBeLessThanOrEqual(card.x + card.width)
  }
  // Text a cook must read at arm's length keeps WCAG AA contrast (4.5:1) against what is really behind it.
  for (const target of [page.getByText('Ghi chú đơn:').first(), page.getByText(/^Chờ \d+ phút$/).first(), page.getByText('Trà đào cam sả').first()]) {
    expect(await target.evaluate(contrastRatio)).toBeGreaterThanOrEqual(4.5)
  }
})

/** Contrast of an element's text over its composited background. Runs in the page, so it must stay self-contained. */
function contrastRatio(el: Element): number {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  // Canvas normalises any CSS colour (oklab, color-mix, ...) to plain RGBA.
  const rgba = (css: string): [number, number, number, number] => {
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#000'
    ctx.fillStyle = css
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    return [r!, g!, b!, a! / 255]
  }
  const over = (top: number[], below: number[]) => {
    const a = top[3]!
    return [0, 1, 2].map(i => top[i]! * a + below[i]! * (1 - a))
  }
  const layers: number[][] = []
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = rgba(getComputedStyle(node).backgroundColor)
    if (bg[3] > 0) layers.push(bg)
    if (bg[3] === 1) break
  }
  let backdrop = [255, 255, 255]
  for (const layer of layers.reverse()) backdrop = over(layer, backdrop)
  const text = rgba(getComputedStyle(el).color)
  const fg = over(text, backdrop)
  const lum = (c: number[]) => c.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const [hi, lo] = [lum(fg), lum(backdrop)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test('kitchen shows warning flags and staff can pause ordering, which closes the menu for guests', async ({ page, browser }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tạm Ngưng E2E')
  await seedCodOrder(slug, { status: 'NEW', fulfillmentType: 'PICKUP', totalVnd: 1_200_000, subtotalVnd: 1_200_000 })
  await seedCodOrder(slug, { status: 'NEW', fulfillmentType: 'PICKUP' })
  await page.goto('/app/kitchen')
  await expect(page.getByTestId(/^kitchen-ticket-/)).toHaveCount(2)

  // Only the big order is flagged, and the badge is words, not just colour.
  await expect(page.getByText('Đơn lớn')).toHaveCount(1)
  await expectNoHorizontalOverflow(page)

  // The same flag shows on the Orders page.
  await page.getByRole('link', { name: 'Đơn hàng', exact: true }).first().click().catch(() => page.goto('/app/orders'))
  await expect(page.getByText('Đơn lớn')).toHaveCount(1)
  await page.goto('/app/kitchen')

  // Open for business, then pause for 30 minutes from the kitchen.
  await page.getByRole('button', { name: 'Bật nhận đơn' }).click()
  await expect(page.getByText('Đang nhận đơn', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Tạm ngưng', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Tạm ngưng 30 phút' }).click()
  await expect(page.getByText(/Đang tạm ngưng nhận đơn đến \d{2}:\d{2}/)).toBeVisible()

  // A guest now sees the store as closed.
  const guest = await (await browser.newContext({ baseURL: testInfo.project.use.baseURL })).newPage()
  await guest.goto(`/s/${slug}`)
  await expect(guest.getByText('Quán đang đóng cửa')).toBeVisible()
  await expect(guest.getByText('Quán đang tạm đóng')).toBeVisible()

  // One tap resumes.
  await page.getByRole('button', { name: 'Mở lại', exact: true }).click()
  await expect(page.getByText(/Đang tạm ngưng nhận đơn đến/)).toHaveCount(0)
  await guest.reload()
  await expect(guest.getByText('Quán đang đóng cửa')).toHaveCount(0)
})

test('kitchen starts an order, ticks its cups one by one, and the last cup sends it to "Xong" and the call screen', async ({ page, context }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tick Ly E2E')
  // "2× Trà đào cam sả, 1× Bạc xỉu": cups 1–2 and 3.
  const order = await seedCodOrder(slug, { status: 'NEW', fulfillmentType: 'PICKUP' })
  await createOrderItem(order, { nameSnapshot: 'Bạc xỉu', qty: 1, optionsSnapshotJson: [] })
  const number = String(order.dailyNumber).padStart(4, '0')
  const ticket = page.getByTestId(`kitchen-ticket-${order.publicCode}`)
  const cup = (n: number, name: string, done: boolean) => ticket.getByRole('checkbox', { name: `Ly ${number}-${n}, ${name}, ${done ? 'đã xong' : 'chưa xong'}` })

  // The call screen runs on another device facing the guests.
  const screen = await context.newPage()
  await screen.goto('/app/call')
  await expect(screen.getByTestId(`call-preparing-${number}`)).toHaveCount(0)

  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/app/kitchen')
  // Waiting: dishes and the cup count, no boxes until it is started.
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('3 ly')
  await expect(ticket.getByRole('checkbox')).toHaveCount(0)
  await ticket.getByRole('button', { name: 'Bắt đầu làm' }).click()
  // The phone follows the card to "Đang làm", where it is ticked.
  await expect(page.getByRole('tab', { name: /^Đang làm/ })).toHaveAttribute('aria-selected', 'true')
  await expect(lane(page, 'doing').getByTestId(`kitchen-ticket-${order.publicCode}`)).toBeVisible()
  await expect(screen.getByTestId(`call-preparing-${number}`)).toBeVisible({ timeout: 10_000 })
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('0/3 ly xong')
  await expect(ticket.getByRole('checkbox')).toHaveCount(3)
  // Wet hands: every box is a full touch target, and nothing scrolls sideways at 360px.
  for (const box of await ticket.getByRole('checkbox').all()) {
    const size = (await box.boundingBox())!
    expect(size.height).toBeGreaterThanOrEqual(44)
    expect(size.width).toBeGreaterThanOrEqual(44)
  }
  await expectNoHorizontalOverflow(page)
  await expect(ticket.getByRole('button', { name: 'Xong cả đơn' })).toBeVisible()

  // A tick is saved, not just drawn. The box ticks at once; reload only once the server has answered, or the
  // reload cancels the save still on its way to a real database.
  const saved = page.waitForResponse(res => res.request().method() === 'PATCH' && res.url().endsWith(`/orders/${order.id}/cups/1`))
  await cup(1, 'Trà đào cam sả', false).click()
  await expect(cup(1, 'Trà đào cam sả', true)).toHaveAttribute('aria-checked', 'true')
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('1/3 ly xong')
  expect((await saved).ok()).toBe(true)
  await page.reload()
  await expect(cup(1, 'Trà đào cam sả', true)).toBeVisible()

  // A cup ticked by mistake can be unticked; the order stays in progress.
  await cup(3, 'Bạc xỉu', false).click()
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('2/3 ly xong')
  await cup(3, 'Bạc xỉu', true).click()
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('1/3 ly xong')
  await expect(ticket.getByText('Đang làm')).toBeVisible()

  // Tablet: same boxes, still no sideways scroll.
  await page.setViewportSize({ width: 1024, height: 768 })
  await expectNoHorizontalOverflow(page)

  await cup(2, 'Trà đào cam sả', false).click()
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('2/3 ly xong')
  await cup(3, 'Bạc xỉu', false).click()
  await expect(ticket).toHaveCount(0)
  await expect(lane(page, 'done').getByTestId(`kitchen-done-${order.publicCode}`)).toBeVisible()
  await expect(screen.getByTestId(`call-ready-${number}`)).toBeVisible({ timeout: 10_000 })

  await page.goto('/app/orders')
  await page.getByRole('tab', { name: /^Sẵn sàng/ }).click()
  await expect(page.getByTestId(`order-card-${order.publicCode}`)).toBeVisible()
})

test('kitchen finishes the whole order while cups are still open', async ({ page }, testInfo) => {
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Xong Cả Đơn E2E')
  const order = await seedCodOrder(slug, { status: 'PREPARING', fulfillmentType: 'DINE_IN' })
  const number = String(order.dailyNumber).padStart(4, '0')
  await page.goto('/app/kitchen')
  const ticket = page.getByTestId(`kitchen-ticket-${order.publicCode}`)
  await ticket.getByRole('checkbox', { name: `Ly ${number}-1, Trà đào cam sả, chưa xong` }).click()
  await expect(ticket.getByTestId('ticket-cups')).toHaveText('1/2 ly xong')
  // The card leaves at once (optimistic); wait for the server before reading the order elsewhere.
  const saved = page.waitForResponse(res => res.url().endsWith(`/orders/${order.id}/status`) && res.request().method() === 'PATCH')
  await ticket.getByRole('button', { name: 'Xong cả đơn' }).click()
  expect((await saved).status()).toBe(200)
  await expect(ticket).toHaveCount(0)

  // Order detail: every cup listed by code, all done.
  await page.goto('/app/orders')
  await page.getByRole('tab', { name: /^Sẵn sàng/ }).click()
  await page.getByTestId(`order-card-${order.publicCode}`).getByRole('button', { name: /^Xem chi tiết đơn/ }).click()
  await expect(page.getByTestId('detail-cup-1')).toContainText(`${number}-1`)
  await expect(page.getByTestId('detail-cup-2')).toContainText('đã xong')
  await expect(page.getByText('Xong ly 1')).toBeVisible()
})
