import { toValue, type MaybeRefOrGetter } from 'vue'
import type { PublicProduct } from '#shared/types/catalog'
import type { RecentOrderItem } from '../utils/recent-orders'
import { planReorder } from '../utils/reorder'

/** Adds a past order's lines to the cart against the current menu ("Đặt lại" and "Sửa đơn"). */
export function useReorder(slug: MaybeRefOrGetter<string>) {
  const cart = useCart(() => toValue(slug))
  const toast = useToast()

  /** Returns true when at least one line was added. */
  function apply(items: readonly RecentOrderItem[], products: readonly PublicProduct[], mode: 'reorder' | 'edit' = 'reorder'): boolean {
    const plan = planReorder(items, products)
    for (const line of plan.lines) cart.add(line)
    if (plan.added === 0) {
      toast.add({ color: 'warning', title: 'Các món không còn phục vụ', description: 'Đơn này không có món nào còn bán lúc này.' })
      return false
    }
    const skipped = plan.skipped > 0 ? `${plan.skipped} món không còn bán đã được bỏ qua.` : undefined
    toast.add(mode === 'edit'
      ? { color: 'success', title: `Đã nạp lại ${plan.added} món`, description: ['Sửa xong rồi bấm đặt món.', skipped].filter(Boolean).join(' ') }
      : { color: 'success', title: `Đã thêm ${plan.added} món vào giỏ`, description: skipped })
    return true
  }

  return { apply }
}
