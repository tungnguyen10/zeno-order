import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicProduct } from '#shared/types/catalog'
import type { RecentOrderItem } from '~/utils/recent-orders'
import { useReorder } from '~/composables/useReorder'

const { toast, cartAdd } = vi.hoisted(() => ({ toast: vi.fn(), cartAdd: vi.fn() }))
mockNuxtImport('useCart', () => () => ({ add: cartAdd }))
mockNuxtImport('useToast', () => () => ({ add: toast }))

const product = (over: Partial<PublicProduct> = {}): PublicProduct => ({
  id: 'p1', categoryId: null, name: 'Cà phê', description: null, basePriceVnd: 20_000, isAvailable: true, imageUrl: null, optionGroups: [], ...over,
})
const item = (over: Partial<RecentOrderItem> = {}): RecentOrderItem => ({ productId: 'p1', name: 'Cà phê', optionValueIds: [], quantity: 2, note: 'ít đá', ...over })

async function setup() {
  let reorder!: ReturnType<typeof useReorder>
  await mountSuspended(defineComponent({ setup() { reorder = useReorder('coffee'); return () => h('div') } }))
  return reorder
}
beforeEach(() => { cartAdd.mockReset(); toast.mockReset() })

describe('useReorder', () => {
  it('adds the still-orderable lines and reports how many were skipped', async () => {
    const { apply } = await setup()
    expect(apply([item(), item({ productId: 'gone' })], [product()])).toBe(true)
    expect(cartAdd).toHaveBeenCalledTimes(1)
    expect(cartAdd).toHaveBeenCalledWith(expect.objectContaining({ productId: 'p1', quantity: 2, note: 'ít đá' }))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'success', title: 'Đã thêm 1 món vào giỏ', description: '1 món không còn bán đã được bỏ qua.' }))
  })

  it('uses edit wording for "Sửa đơn" so the guest knows to review and re-place the order', async () => {
    const { apply } = await setup()
    expect(apply([item()], [product()], 'edit')).toBe(true)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đã nạp lại 1 món', description: 'Sửa xong rồi bấm đặt món.' }))
  })

  it('warns and returns false when nothing is orderable any more', async () => {
    const { apply } = await setup()
    expect(apply([item()], [product({ isAvailable: false })])).toBe(false)
    expect(cartAdd).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning', title: 'Các món không còn phục vụ' }))
  })
})
