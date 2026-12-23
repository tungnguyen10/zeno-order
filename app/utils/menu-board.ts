import { groupByCategory } from '#shared/menu-groups'
import type { PublicMenu } from '#shared/types/catalog'
import type { DisplayTableOrder } from '#shared/types/displays'

/** Giá gọn cho bảng món treo tường: 29.000đ → "29k", 29.500đ → "29,5k", dưới 1.000đ giữ nguyên "500đ". */
export function shortVnd(vnd: number): string {
  if (vnd < 1000) return `${vnd}đ`
  const thousands = Math.round(vnd / 100) / 10
  return `${String(thousands).replace('.', ',')}k`
}

export interface BoardCategory {
  id: string
  name: string
  imageUrl: string | null
  /** Phụ thu thường gặp của nhóm, ví dụ "Size +6k · Topping +5k–7k". Null khi không có món nào có phụ thu. */
  extras: string | null
  products: { id: string, name: string, priceVnd: number, available: boolean }[]
}

/**
 * Thực đơn cho TV bảng món: theo nhóm như trang menu, mỗi món một dòng tên + giá. Tuỳ chọn có phụ thu gom lên đầu nhóm
 * (cùng tên nhóm tuỳ chọn thì lấy khoảng giá thấp nhất–cao nhất), để TV không phải liệt kê từng size, từng topping.
 */
export function boardCategories(menu: Pick<PublicMenu, 'categories' | 'products'>): BoardCategory[] {
  return groupByCategory(menu.categories, menu.products).map((group) => {
    const deltas = new Map<string, { min: number, max: number }>()
    for (const product of group.products) {
      for (const optionGroup of product.optionGroups) {
        for (const value of optionGroup.values) {
          if (value.priceDeltaVnd <= 0) continue
          const range = deltas.get(optionGroup.name)
          if (range) {
            range.min = Math.min(range.min, value.priceDeltaVnd)
            range.max = Math.max(range.max, value.priceDeltaVnd)
          }
          else deltas.set(optionGroup.name, { min: value.priceDeltaVnd, max: value.priceDeltaVnd })
        }
      }
    }
    const extras = [...deltas].map(([name, { min, max }]) => `${name} +${min === max ? shortVnd(min) : `${shortVnd(min)}–${shortVnd(max)}`}`)
    return {
      id: group.id ?? 'other',
      name: group.name,
      imageUrl: menu.categories.find(category => category.id === group.id)?.imageUrl ?? null,
      extras: extras.length ? extras.slice(0, 3).join(' · ') : null,
      products: group.products.map(product => ({ id: product.id, name: product.name, priceVnd: product.basePriceVnd, available: product.isAvailable })),
    }
  })
}

/** Bước làm của đơn tại bàn, như khách thấy trên TV. */
export function tableOrderLabel(order: Pick<DisplayTableOrder, 'status' | 'cupsDone' | 'cupsTotal'>): string {
  switch (order.status) {
    case 'NEW': return 'Đã nhận đơn'
    case 'PREPARING': return order.cupsTotal > 1 && order.cupsDone > 0 ? `Đang làm · ${order.cupsDone}/${order.cupsTotal}` : 'Đang làm'
    default: return 'Đang mang ra'
  }
}
