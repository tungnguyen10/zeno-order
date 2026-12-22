import { expect, test, type Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { closeDb, getDb } from '../../server/db/client'
import { stores } from '../../server/db/schema'
import { createCategory, createProduct, createTable } from '../support/fixtures'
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
  const ticket = tv.getByTestId('tv-lane-doing').getByTestId(`tv-ticket-${cooking.publicCode}`)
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

  // Revoked: the TV stops showing orders at its next refresh.
  page.once('dialog', dialog => void dialog.accept())
  await page.getByRole('button', { name: 'Thu hồi TV bếp' }).click()
  await expect(page.getByTestId('display-links').getByRole('listitem')).toHaveCount(1)
  await expect(tv.getByTestId('display-unavailable')).toContainText('Link TV này không còn dùng được', { timeout: 15_000 })
  await tv.goto('/tv/not-a-real-link-but-long-enough-to-look-like-one')
  await expect(tv.getByTestId('display-unavailable')).toBeVisible()
  await tvContext.close()
})
