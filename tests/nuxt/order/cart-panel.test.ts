import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, within } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrderCartPanel from '~/components/order/CartPanel.vue'
import { addLine, emptyCart, serializeCart } from '~/utils/cart-storage'

const KEY = 'zeno:cart:demo'

beforeEach(() => {
  localStorage.clear()
  clearNuxtState()
})

describe('OrderCartPanel', () => {
  it('asks for a first dish and has no order button while the cart is empty', async () => {
    await renderSuspended(OrderCartPanel, { props: { slug: 'demo' } })
    expect(await screen.findByText('Chọn món bên trái để thêm vào giỏ.')).toBeTruthy()
    expect(screen.queryByTestId('cart-bar')).toBeNull()
  })

  it('lists the lines and carries the single order button at its foot', async () => {
    const cart = addLine(emptyCart(), { productId: 'p1', name: 'Trà sữa', optionValueIds: ['v'], optionLabels: ['L', '70%'], unitPriceVnd: 35_000, quantity: 2, note: '' }, () => 'l1')
    localStorage.setItem(KEY, serializeCart(cart))
    const onOpen = vi.fn()
    await renderSuspended(OrderCartPanel, { props: { slug: 'demo', onOpen } })
    const panel = await screen.findByTestId('cart-panel')
    expect(within(panel).getByText('Trà sữa')).toBeTruthy()
    expect(within(panel).getByText('L · 70%')).toBeTruthy()
    const button = within(panel).getByTestId('cart-bar')
    expect(button.textContent).toContain('Đặt món • 2 món')
    expect(button.textContent).toContain('70.000đ')
    expect(button.closest('.fixed')).toBeNull()
    await fireEvent.click(button)
    expect(onOpen).toHaveBeenCalledOnce()
  })
})
