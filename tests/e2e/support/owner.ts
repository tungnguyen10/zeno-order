import { randomUUID } from 'node:crypto'
import { expect, type Page, type TestInfo } from '@playwright/test'

export const E2E_PASSWORD = 'E2e-Password-123'

/**
 * One letter per Playwright project, so ids made at the same millisecond by projects running in parallel CI jobs
 * (they share the test Auth) never collide.
 */
export function projectTag(testInfo: TestInfo): string {
  return ({ 'mobile-safari': 's', 'desktop-chrome': 'd' } as Record<string, string>)[testInfo.project.name] ?? 'c'
}

export function uniqueStamp(testInfo: TestInfo): string {
  return `${Date.now().toString(36)}${randomUUID().slice(0, 8)}${projectTag(testInfo)}`
}

/**
 * Mã cửa hàng cố định cho mọi cửa hàng e2e tạo qua onboarding: mỗi test tự tạo tổ chức riêng mà mã chỉ cần duy nhất
 * trong một tổ chức, nên không cần sinh ngẫu nhiên. Số đơn của các cửa hàng này có dạng `T01-YYMMDD-NNNN`.
 */
export const E2E_STORE_CODE = 'T01'

/** Real Neon Auth sign-up + onboarding; ends on /app/orders at a 360px viewport. */
export async function signUpAndOnboard(page: Page, testInfo: TestInfo, storeName: string): Promise<{ slug: string, email: string }> {
  const stamp = uniqueStamp(testInfo)
  const email = `e2e+ci${process.env.GITHUB_RUN_ID ?? 'local'}-${stamp}@example.com`
  const slug = `e2e-${stamp}`
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/signup')
  await page.getByLabel('Tên của bạn').fill('Chủ Quán E2E')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Tạo tài khoản' }).click()
  await expect(page).toHaveURL(/\/onboarding$/)
  // A redirect back to login must fail here, not consume the entire journey timeout.
  await expect(page.getByLabel('Tên doanh nghiệp')).toBeVisible()
  await page.getByLabel('Tên doanh nghiệp').fill(`${storeName} Group`)
  await page.getByLabel('Tên cửa hàng').fill(storeName)
  await page.getByLabel('Đường dẫn cửa hàng').fill(slug)
  await page.getByLabel('Mã cửa hàng').fill(E2E_STORE_CODE)
  await page.getByRole('button', { name: 'Tạo cửa hàng' }).click()
  await expect(page).toHaveURL(/\/app\/orders$/)
  await expect(page.getByTestId('active-store-name')).toHaveText(storeName)
  return { slug, email }
}
