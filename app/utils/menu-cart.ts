import type { CartLine } from './cart-storage'

/** Số phần của từng món đang có trong giỏ (mọi tuỳ chọn cộng lại), để thẻ món hiện "2 trong giỏ" hoặc bộ − 2 +. */
export function cartQuantityByProduct(lines: readonly Pick<CartLine, 'productId' | 'quantity'>[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const line of lines) totals.set(line.productId, (totals.get(line.productId) ?? 0) + line.quantity)
  return totals
}

/** Dòng "trơn" của một món (không tuỳ chọn, không ghi chú): dòng mà nút − trên thẻ món bớt đi. */
export function plainLineOf<T extends Pick<CartLine, 'productId' | 'optionValueIds' | 'note'>>(lines: readonly T[], productId: string): T | undefined {
  return lines.find(line => line.productId === productId && line.optionValueIds.length === 0 && !line.note)
}

/** Tuỳ chọn chọn-một mà mọi giá trị đều ngắn (M/L, 50%, Ít đá) thì hiện thành nút xếp ngang thay vì từng hàng. */
export const OPTION_CHIP_MAX_LENGTH = 12
export function showsAsChips(group: { maxSelect: number, values: readonly { name: string }[] }): boolean {
  return group.maxSelect === 1 && group.values.length > 0 && group.values.length <= 6
    && group.values.every(value => value.name.length <= OPTION_CHIP_MAX_LENGTH)
}

/** Số cột cho nhóm nút: tối đa 4, đủ để 3 giá trị (Bình thường / Ít đá / Không đá) nằm một hàng. */
export function chipColumns(count: number): number {
  return count <= 4 ? count : Math.ceil(count / 2)
}
