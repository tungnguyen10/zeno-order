import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it, vi } from 'vitest'
import MenuProductCard from '~/components/menu/ProductCard.vue'
import type { PublicProduct } from '#shared/types/catalog'

const plain: PublicProduct = { id: 'flan', categoryId: null, name: 'Bánh flan', description: null, basePriceVnd: 20000, isAvailable: true, imageUrl: null, optionGroups: [] }
const withOptions: PublicProduct = {
  ...plain, id: 'tea', name: 'Trà sữa',
  optionGroups: [{ id: 'size', name: 'Size', required: true, minSelect: 1, maxSelect: 1, values: [{ id: 'm', name: 'M', priceDeltaVnd: 0 }] }],
}

describe('MenuProductCard', () => {
  it('a product without options turns into a − n + stepper once it is in the cart', async () => {
    const onAdd = vi.fn()
    const onDecrement = vi.fn()
    await renderSuspended(MenuProductCard, { props: { product: plain, canOrder: true, inCart: 2, onAdd, onDecrement } })
    expect(screen.getByLabelText('2 Bánh flan trong giỏ').textContent).toBe('2')
    await fireEvent.click(screen.getByRole('button', { name: 'Bớt 1 Bánh flan' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm Bánh flan' }))
    expect(onDecrement).toHaveBeenCalledTimes(1)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('a product with options shows how many are in the cart and keeps the single + (opens the sheet)', async () => {
    await renderSuspended(MenuProductCard, { props: { product: withOptions, canOrder: true, inCart: 1 } })
    expect(screen.getByTestId('in-cart-badge').textContent).toContain('1 trong giỏ')
    expect(screen.queryByRole('button', { name: 'Bớt 1 Trà sữa' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Thêm Trà sữa' })).toBeTruthy()
  })

  it('shows only the + button when the product is not in the cart', async () => {
    await renderSuspended(MenuProductCard, { props: { product: plain, canOrder: true } })
    expect(screen.queryByRole('button', { name: 'Bớt 1 Bánh flan' })).toBeNull()
    expect(screen.queryByTestId('in-cart-badge')).toBeNull()
  })
})
