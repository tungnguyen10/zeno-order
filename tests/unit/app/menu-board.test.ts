import { describe, expect, it } from 'vitest'
import type { PublicProduct } from '../../../shared/types/catalog'
import { boardCategories, shortVnd, tableOrderLabel } from '../../../app/utils/menu-board'

const product = (over: Partial<PublicProduct> & { id: string, name: string }): PublicProduct => ({
  categoryId: null, description: null, basePriceVnd: 30_000, isAvailable: true, imageUrl: null, optionGroups: [], ...over,
})
const group = (name: string, deltas: number[]) => ({
  id: name, name, required: false, minSelect: 0, maxSelect: 1, values: deltas.map((delta, index) => ({ id: `${name}-${index}`, name: `v${index}`, priceDeltaVnd: delta })),
})

describe('shortVnd', () => {
  it.each([[29_000, '29k'], [29_500, '29,5k'], [100_000, '100k'], [1_000, '1k'], [500, '500đ'], [0, '0đ']])('%i → %s', (vnd, text) => {
    expect(shortVnd(vnd)).toBe(text)
  })
})

describe('boardCategories', () => {
  it('groups like the menu page and sums up surcharges per option group', () => {
    const categories = [{ id: 'tea', name: 'Trà sữa', imageUrl: 'https://img/tea.png' }, { id: 'empty', name: 'Rỗng', imageUrl: null }]
    const products = [
      product({ id: 'a', name: 'Trà sữa trân châu', categoryId: 'tea', basePriceVnd: 35_000, optionGroups: [group('Size', [0, 6000]), group('Topping', [5000, 7000])] }),
      product({ id: 'b', name: 'Hồng trà sữa', categoryId: 'tea', isAvailable: false, optionGroups: [group('Size', [0, 6000]), group('Đường', [0, 0])] }),
      product({ id: 'c', name: 'Bánh flan', basePriceVnd: 20_000 }),
    ]
    const board = boardCategories({ categories, products })
    expect(board.map(c => c.name)).toEqual(['Trà sữa', 'Món khác'])
    expect(board[0]).toMatchObject({ id: 'tea', imageUrl: 'https://img/tea.png', extras: 'Size +6k · Topping +5k–7k' })
    expect(board[0]!.products).toEqual([
      { id: 'a', name: 'Trà sữa trân châu', priceVnd: 35_000, available: true },
      { id: 'b', name: 'Hồng trà sữa', priceVnd: 30_000, available: false },
    ])
    expect(board[1]).toMatchObject({ id: 'other', extras: null })
  })
})

describe('tableOrderLabel', () => {
  it('says the step a guest cares about', () => {
    expect(tableOrderLabel({ status: 'NEW', cupsDone: 0, cupsTotal: 2 })).toBe('Đã nhận đơn')
    expect(tableOrderLabel({ status: 'PREPARING', cupsDone: 0, cupsTotal: 3 })).toBe('Đang làm')
    expect(tableOrderLabel({ status: 'PREPARING', cupsDone: 1, cupsTotal: 3 })).toBe('Đang làm · 1/3')
    expect(tableOrderLabel({ status: 'READY', cupsDone: 3, cupsTotal: 3 })).toBe('Đang mang ra')
    expect(tableOrderLabel({ status: 'DELIVERING', cupsDone: 3, cupsTotal: 3 })).toBe('Đang mang ra')
  })
})
