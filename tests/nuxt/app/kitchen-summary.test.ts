import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import KitchenSummary from '~/components/app/KitchenSummary.vue'
import type { KitchenItemTotal } from '~/utils/kitchen'

const item = (name: string, qty: number, options: string[] = []): KitchenItemTotal => ({ key: name + options.join(), name, options, qty })
const items = [item('Cà phê', 9), item('Trà đào', 5, ['Ít đường']), item('Bánh mì', 3), item('Sinh tố', 2), item('Nước suối', 1)]

describe('KitchenSummary', () => {
  it('lists what to make with the total number of portions', async () => {
    await renderSuspended(KitchenSummary, { props: { items } })
    expect(screen.getByRole('heading', { name: 'Cần làm' })).toBeTruthy()
    expect(screen.getByText('20 phần')).toBeTruthy()
    expect(screen.getByText('Cà phê').parentElement?.textContent).toContain('9')
    expect(screen.getByText(/Ít đường/)).toBeTruthy()
  })

  it('on mobile shows the first three lines and expands on demand', async () => {
    await renderSuspended(KitchenSummary, { props: { items } })
    const hiddenOnMobile = () => screen.getAllByRole('listitem').filter(li => li.className.includes('hidden')).length
    expect(hiddenOnMobile()).toBe(2)
    const toggle = screen.getByRole('button', { name: 'Xem tất cả (5)' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await fireEvent.click(toggle)
    expect(hiddenOnMobile()).toBe(0)
    expect(screen.getByRole('button', { name: 'Thu gọn' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('has no expand button when everything already fits', async () => {
    await renderSuspended(KitchenSummary, { props: { items: items.slice(0, 3) } })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
