import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { checkoutInputSchema, type CheckoutBody } from '#shared/schemas/checkout'
import { updateStoreInputSchema } from '#shared/schemas/identity'
import type { StoreContext } from '../../server/auth/guards'
import { closeDb, getDb } from '../../server/db/client'
import { orders, stores } from '../../server/db/schema'
import { createOrder, type CreateOrderDeps } from '../../server/services/ordering/create-order'
import { getStoreDetail, updateStore } from '../../server/services/store/settings'
import { openStore, pickupBody, seedMenu, type SeededMenu } from '../support/checkout-fixtures'
import { resetDb } from '../support/db'
import { createStore, createTenant } from '../support/fixtures'

// Giai đoạn 2, E2: chủ quán tự nhập mã cửa hàng; mã bị khóa khi đã có đơn mang mã đó.

type Tenant = Awaited<ReturnType<typeof createTenant>>
let tenant: Tenant
let menu: SeededMenu
let seq = 0

const ctxOf = (t: Tenant = tenant, storeId = t.store.id): StoreContext => ({ orgId: t.org.id, storeId, role: 'OWNER', userId: t.owner.userId })
const setCode = (code: string | null, ctx = ctxOf()) => updateStore(getDb(), ctx, updateStoreInputSchema.parse({ code }))

const place = (deps?: CreateOrderDeps) => {
  seq++
  const body: CheckoutBody = pickupBody(menu, { customer: { name: 'Lan', phone: `0913${String(seq).padStart(6, '0')}` } })
  return createOrder(getDb(), { slug: tenant.store.slug, input: checkoutInputSchema.parse(body), ip: `198.51.100.${seq % 250}` }, deps)
}

beforeEach(async () => {
  await resetDb()
  tenant = await createTenant('code')
  await openStore(tenant.store.id)
  menu = await seedMenu(tenant.store)
})

afterAll(async () => {
  await closeDb()
})

describe('E2 — entering and changing the store code', () => {
  it('starts without a code, and the owner can enter one (normalized)', async () => {
    expect(await getStoreDetail(getDb(), ctxOf())).toMatchObject({ code: null, codeLocked: false })
    expect(await setCode(' q7 ')).toMatchObject({ code: 'Q7', codeLocked: false })
  })

  it('can be entered later even when the store already has orders without a code', async () => {
    await place()
    expect(await setCode('Q7')).toMatchObject({ code: 'Q7', codeLocked: false })
  })

  it('can be changed or cleared freely before any order carries it', async () => {
    await setCode('Q7')
    expect(await setCode('HN01')).toMatchObject({ code: 'HN01' })
    expect(await setCode(null)).toMatchObject({ code: null })
  })

  it('is locked once an order carries it: changing or clearing it is a STATUS_CONFLICT', async () => {
    await setCode('Q7')
    const placed = await place()
    expect(placed.response.orderNumber).toMatch(/^Q7-\d{6}-0001$/)
    expect(await getStoreDetail(getDb(), ctxOf())).toMatchObject({ code: 'Q7', codeLocked: true })

    await expect(setCode('HN01')).rejects.toMatchObject({ code: 'STATUS_CONFLICT', details: { reason: 'STORE_CODE_LOCKED' } })
    await expect(setCode(null)).rejects.toMatchObject({ code: 'STATUS_CONFLICT' })
    const [row] = await getDb().select({ code: stores.code }).from(stores).where(eq(stores.id, tenant.store.id))
    expect(row!.code).toBe('Q7')
  })

  it('still allows saving the same code and other settings once locked', async () => {
    await setCode('Q7')
    await place()
    expect(await setCode('q7')).toMatchObject({ code: 'Q7', codeLocked: true })
    expect(await updateStore(getDb(), ctxOf(), { name: 'Quán Q7' })).toMatchObject({ name: 'Quán Q7', code: 'Q7' })
  })

  it('only counts this store\'s orders when deciding the lock', async () => {
    const other = await createStore(tenant.org.id, 'code-b')
    await setCode('Q7')
    await place()
    const otherCtx = ctxOf(tenant, other.id)
    await setCode('HN01', otherCtx)
    expect(await setCode('HN02', otherCtx)).toMatchObject({ code: 'HN02', codeLocked: false })
  })

  it('rejects a code already used by another store of the organization, on the code field', async () => {
    const other = await createStore(tenant.org.id, 'code-b')
    await setCode('Q7')
    await expect(setCode('Q7', ctxOf(tenant, other.id))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'code', message: 'Mã này đã được dùng cho cửa hàng khác trong tổ chức' }],
    })
  })

  it('accepts the same code in another organization', async () => {
    const b = await createTenant('code-b')
    await setCode('Q7')
    expect(await setCode('Q7', ctxOf(b))).toMatchObject({ code: 'Q7' })
  })

  it('never lets an order with the old code slip in while the code is being changed', async () => {
    await setCode('Q7')
    let reachedCommit!: () => void
    const atCommit = new Promise<void>((resolve) => { reachedCommit = resolve })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })

    // Đơn đang tạo đã cấp số `Q7-…` và dừng ngay trước commit, vẫn giữ khóa đọc mã.
    const placing = place({ beforeCommit: async () => { reachedCommit(); await gate } })
    await atCommit
    const changing = updateStore(getDb(), ctxOf(), { code: 'HN01' }).then(() => 'changed', (err: { code?: string }) => err.code)
    await new Promise(resolve => setTimeout(resolve, 300))
    release()

    expect((await placing).response.orderNumber).toMatch(/^Q7-/)
    expect(await changing).toBe('STATUS_CONFLICT')
    const [row] = await getDb().select({ code: stores.code }).from(stores).where(eq(stores.id, tenant.store.id))
    expect(row!.code).toBe('Q7')
    const numbers = await getDb().select({ orderNumber: orders.orderNumber }).from(orders).where(eq(orders.storeId, tenant.store.id))
    expect(numbers.every(order => order.orderNumber.startsWith('Q7-'))).toBe(true)
  })
})
