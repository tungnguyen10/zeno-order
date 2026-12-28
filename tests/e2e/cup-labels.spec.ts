import { expect, test, type Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { orders } from '../../server/db/schema'
import { createOrderItem } from '../support/order-fixtures'
import { seedCodOrder } from './support/flows'
import { expectNoHorizontalOverflow } from './support/layout'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

/**
 * Browser printing goes through a hidden iframe and `print()`. Record what would have been printed instead of opening
 * the dialog: each entry is the HTML of one print job.
 */
async function recordPrints(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string[] }
    w.__printed = []
    const append = Node.prototype.appendChild
    Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
      const result = append.call(this, node) as T
      if (node instanceof HTMLIFrameElement && node.contentWindow) {
        const frame = node
        node.contentWindow.print = () => void w.__printed.push(frame.contentDocument!.documentElement.outerHTML)
      }
      return result
    }
  })
}
const printed = (page: Page) => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed)
const labelsIn = (html: string) => [...html.matchAll(/data-cup="([^"]+)"/g)].map(match => match[1])
async function nextJob(page: Page, before: number) {
  await expect.poll(async () => (await printed(page)).length).toBe(before + 1)
  return (await printed(page))[before]!
}

async function seedThreeCups(slug: string, over: Parameters<typeof seedCodOrder>[1] = {}) {
  // "2× Trà đào cam sả, 1× Bạc xỉu": cups 1–2 and 3. The customer's details must never reach a label.
  const order = await seedCodOrder(slug, { fulfillmentType: 'PICKUP', customerName: 'Khách Bí Mật', customerPhone: '0909888777', ...over })
  await createOrderItem(order, { nameSnapshot: 'Bạc xỉu', qty: 1, optionsSnapshotJson: [] })
  return { order, number: String(order.dailyNumber).padStart(4, '0') }
}

test('kitchen prints one label per cup, and reprints all, one dish or one cup', async ({ page }, testInfo) => {
  test.slow()
  await recordPrints(page)
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tem E2E')
  const { order, number } = await seedThreeCups(slug, { status: 'PREPARING' })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/app/kitchen')
  const ticket = page.getByTestId(`kitchen-ticket-${order.publicCode}`)
  await expect(ticket).toBeVisible()

  await ticket.getByRole('button', { name: 'In tem', exact: true }).click()
  const all = await nextJob(page, 0)
  expect(labelsIn(all)).toEqual([`${number}-1`, `${number}-2`, `${number}-3`])
  expect(all).toContain(`${number}-3 · 3/3`)
  expect(all).toContain('Bạc xỉu')
  expect(all).toContain(order.orderNumber)
  for (const secret of ['Khách Bí Mật', '0909888777']) expect(all).not.toContain(secret)
  expect(all).not.toContain('In lại')

  // Reprint sheet: fits the phone, every target is a full touch target.
  await ticket.getByRole('button', { name: 'In lại tem' }).click()
  const sheet = page.getByTestId('reprint-sheet')
  await expect(sheet).toBeVisible()
  await expectNoHorizontalOverflow(page)
  // Polled: the sheet slides in, and WebKit can measure a box a hair short mid-animation.
  for (const target of await sheet.getByRole('checkbox').all()) await expect.poll(async () => (await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  await expect(page.getByRole('button', { name: 'Chọn tem để in lại' })).toBeDisabled()

  // One torn cup.
  await sheet.getByRole('checkbox', { name: `${number}-2` }).click()
  await page.getByRole('button', { name: 'In 1 tem' }).click()
  const one = await nextJob(page, 1)
  expect(labelsIn(one)).toEqual([`${number}-2`])
  expect(one).toContain(`${number}-2 · 2/3`)
  expect(one).toMatch(/In lại \d{2}:\d{2}/)
  await expect(sheet).toHaveCount(0)

  // One dish: both of its cups.
  await ticket.getByRole('button', { name: 'In lại tem' }).click()
  await page.getByTestId('reprint-sheet').getByRole('checkbox', { name: /Trà đào cam sả .*· 2 tem/ }).click()
  await page.getByRole('button', { name: 'In 2 tem' }).click()
  expect(labelsIn(await nextJob(page, 2))).toEqual([`${number}-1`, `${number}-2`])

  // Everything.
  await ticket.getByRole('button', { name: 'In lại tem' }).click()
  await page.getByRole('button', { name: 'In lại tất cả 3 tem' }).click()
  expect(labelsIn(await nextJob(page, 3))).toEqual([`${number}-1`, `${number}-2`, `${number}-3`])
})

test('order detail reprints labels of an order that is already ready', async ({ page }, testInfo) => {
  await recordPrints(page)
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tem Chi Tiết')
  const { order, number } = await seedThreeCups(slug, { status: 'READY' })
  await page.goto('/app/orders')
  await page.getByRole('tab', { name: /^Sẵn sàng/ }).click()
  await page.getByTestId(`order-card-${order.publicCode}`).getByRole('button', { name: /^Xem chi tiết đơn/ }).click()
  await expect(page.getByTestId('detail-cup-3')).toContainText('đã xong')
  await page.getByRole('button', { name: 'In lại tem' }).click()
  await page.getByTestId('reprint-sheet').getByRole('checkbox', { name: `${number}-3` }).click()
  await page.getByRole('button', { name: 'In 1 tem' }).click()
  const job = await nextJob(page, 0)
  expect(labelsIn(job)).toEqual([`${number}-3`])
  expect(job).toContain('In lại')
})

test('with "Tự in tem khi bắt đầu làm" on, starting an order prints its labels by itself, once', async ({ page }, testInfo) => {
  test.slow()
  await recordPrints(page)
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Tự In Tem')
  const { order, number } = await seedThreeCups(slug, { status: 'NEW' })
  await page.goto('/app/kitchen')
  const ticket = page.getByTestId(`kitchen-ticket-${order.publicCode}`)
  await expect(ticket).toBeVisible()

  await page.getByRole('button', { name: 'Cài đặt in bếp' }).click()
  await page.getByRole('switch', { name: 'Tự in tem khi bắt đầu làm' }).click()
  await expect(page.getByRole('switch', { name: 'Tự in tem khi bắt đầu làm' })).toBeChecked()
  await expect(page.getByText('Chỉ bật tự in trên một máy nối với máy in, để không in hai lần.')).toBeVisible()
  await page.keyboard.press('Escape')

  // Nothing printed for what was already on screen.
  expect(await printed(page)).toEqual([])
  await ticket.getByRole('button', { name: 'Bắt đầu làm' }).click()
  const job = await nextJob(page, 0)
  expect(labelsIn(job)).toEqual([`${number}-1`, `${number}-2`, `${number}-3`])

  // Later polls do not print it again, and neither does a reload.
  await page.waitForTimeout(6000)
  expect(await printed(page)).toHaveLength(1)
  await page.reload()
  await expect(ticket).toBeVisible()
  await page.waitForTimeout(6000)
  expect(await printed(page)).toHaveLength(0)
})

test('with "Tự in tem khi bắt đầu làm" on, an order finished straight from "Chờ làm" ("Xong cả đơn") still gets its labels, once', async ({ page }, testInfo) => {
  test.slow()
  await recordPrints(page)
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Xong Thẳng')
  const { order, number } = await seedThreeCups(slug, { status: 'NEW' })
  await page.goto('/app/kitchen')
  const ticket = page.getByTestId(`kitchen-ticket-${order.publicCode}`)
  await expect(ticket).toBeVisible()
  await page.getByRole('button', { name: 'Cài đặt in bếp' }).click()
  await page.getByRole('switch', { name: 'Tự in tem khi bắt đầu làm' }).click()
  await expect(page.getByRole('switch', { name: 'Tự in tem khi bắt đầu làm' })).toBeChecked()
  await page.keyboard.press('Escape')

  // Never "Bắt đầu làm": the order goes from waiting to done in one tap.
  await ticket.getByRole('button', { name: 'Xong cả đơn' }).click()
  await expect.poll(async () => (await getDb().select({ status: orders.status }).from(orders).where(eq(orders.id, order.id)))[0]!.status).toBe('READY')
  await expect.poll(async () => (await printed(page)).length, { timeout: 10_000 }).toBe(1)
  const job = (await printed(page))[0]!
  expect(labelsIn(job)).toEqual([`${number}-1`, `${number}-2`, `${number}-3`])
  await page.waitForTimeout(6000)
  expect(await printed(page)).toHaveLength(1)
})
