import { expect, test, type Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { createCategory, createProduct, createTable } from '../support/fixtures'
import { createOrderRow } from '../support/order-fixtures'
import { seedCodOrder } from './support/flows'
import { expectNoHorizontalOverflow } from './support/layout'
import { signUpAndOnboard } from './support/owner'

test.afterAll(async () => {
  await closeDb()
})

const TV = { width: 1920, height: 1080 }

async function createLink(page: Page, kind: 'KITCHEN' | 'MENU'): Promise<string> {
  await page.getByTestId(`create-display-${kind}`).click()
  const field = page.getByRole('textbox', { name: 'Link TV' })
  await expect(field).toHaveValue(/\/tv\/[\w-]{43}$/)
  const url = await field.inputValue()
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  return new URL(url).pathname
}

async function expectFitsScreen(page: Page) {
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }))
  expect(overflow).toEqual({ x: 0, y: 0 })
}

test('the owner makes TV links that open without signing in, and revoking one stops it', async ({ page, browser }, testInfo) => {
  test.slow()
  const { slug } = await signUpAndOnboard(page, testInfo, 'Quán Link TV')
  const [store] = await getDb().select().from(stores).where(eq(stores.slug, slug))
  const ref = { id: store!.id, orgId: store!.orgId }
  const tea = await createCategory(ref, 'Trà sữa', { position: 1 })
  await createProduct(ref, { name: 'Trà sữa trân châu', basePriceVnd: 35_000, categoryId: tea.id })
  await createProduct(ref, { name: 'Trà dâu tây', basePriceVnd: 39_000, categoryId: tea.id, isAvailable: false })
  const { table } = await createTable(ref, '02', { displayName: 'Bàn 02' })
  const cooking = await seedCodOrder(slug, { status: 'PREPARING', fulfillmentType: 'DINE_IN', tableId: table.id, tableLabel: 'Bàn 02', customerName: 'Chị Lan Bí Mật', customerPhone: '0987654321' })

  await page.goto('/app/settings?tab=displays')
  await expectNoHorizontalOverflow(page)
  const kitchenPath = await createLink(page, 'KITCHEN')
  const menuPath = await createLink(page, 'MENU')
  await expect(page.getByTestId('display-links').getByRole('listitem')).toHaveCount(2)

  // A TV browser with no account at all.
  const tvContext = await browser.newContext({ viewport: TV })
  const tv = await tvContext.newPage()
  await tv.goto(kitchenPath)
  const ticket = tv.getByTestId('tv-lane-doing').getByTestId(`tv-ticket-${cooking.id}`)
  await expect(ticket).toBeVisible()
  await expect(ticket).toContainText('Bàn 02')
  await expect(tv.getByTestId('kitchen-tv')).not.toContainText('Chị Lan Bí Mật')
  for (const role of ['button', 'link', 'checkbox'] as const) await expect(tv.getByRole(role)).toHaveCount(0)
  await expectFitsScreen(tv)

  const board = await tvContext.newPage()
  await board.goto(menuPath)
  await expect(board.getByTestId('menu-tv')).toContainText('Quán Link TV')
  await expect(board.getByTestId(`menu-tv-category-${tea.id}`)).toContainText('Trà sữa trân châu')
  await expect(board.getByTestId(`menu-tv-category-${tea.id}`)).toContainText('35k')
  await expect(board.locator('[data-sold-out]')).toContainText('Trà dâu tây')
  await expect(board.getByTestId(`menu-tv-table-${cooking.dailyNumber}`)).toContainText('Đang làm')
  await expect(board.getByTestId('menu-tv-qr')).toBeVisible()
  await expect(board.getByTestId('menu-tv')).not.toContainText('Chị Lan Bí Mật')
  await expectFitsScreen(board)

  // A backlog of forgotten orders (61 "Đang làm" from three days ago, 12 served dine-in orders from last night) must
  // not push today's order off either TV. The kitchen TV only receives the fields it shows.
  const daysAgo = new Date(Date.now() - 3 * 24 * 3_600_000)
  for (let i = 0; i < 61; i++) await createOrderRow(ref, { status: 'PREPARING', createdAt: daysAgo })
  for (let i = 0; i < 12; i++) await createOrderRow(ref, { status: 'READY', fulfillmentType: 'DINE_IN', tableId: table.id, tableLabel: 'Bàn 02', createdAt: new Date(Date.now() - 13 * 3_600_000) })
  // The same public endpoint the TV polls, asked directly once every row is in.
  const live = await tvContext.request.get(`${kitchenPath.replace('/tv/', '/api/public/displays/')}/live`)
  expect(live.ok()).toBe(true)
  const lanes = await live.json() as { preparing: Record<string, unknown>[], waiting: unknown[], done: unknown[] }
  expect(lanes.preparing).toHaveLength(60)
  expect(lanes.preparing.at(-1)!.id).toBe(cooking.id)
  const allowed = new Set(['id', 'dailyNumber', 'status', 'fulfillmentType', 'tableName', 'notes', 'createdAt', 'items', 'cupsDone', 'cupsTotal', 'readyAt'])
  for (const order of lanes.preparing) expect(Object.keys(order).filter(key => !allowed.has(key))).toEqual([])
  for (const secret of ['Chị Lan Bí Mật', '0987654321', cooking.publicCode, cooking.orderNumber, 'totalVnd', 'paymentStatus']) expect(JSON.stringify(lanes)).not.toContain(secret)
  // A poll that starts after the backlog is in.
  const menuPoll = await board.waitForRequest(req => req.url().endsWith(`${menuPath.replace('/tv/', '/api/public/displays/')}/live`), { timeout: 15_000 })
  await menuPoll.response()
  await expect(board.getByTestId(`menu-tv-table-${cooking.dailyNumber}`)).toContainText('Đang làm')
  await expect(board.getByTestId(/^menu-tv-table-/)).toHaveCount(1)

  // Revoked: the TV stops showing orders at its next refresh.
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: 'Thu hồi TV bếp' }).click()
  await expect(page.getByTestId('display-links').getByRole('listitem')).toHaveCount(1)
  await expect(tv.getByTestId('display-unavailable')).toContainText('Link TV này không còn dùng được', { timeout: 15_000 })
  await tv.goto('/tv/not-a-real-link-but-long-enough-to-look-like-one')
  await expect(tv.getByTestId('display-unavailable')).toBeVisible()
  await tvContext.close()
})
