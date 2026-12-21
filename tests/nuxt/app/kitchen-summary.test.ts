import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, within } from '@testing-library/vue'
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

  it('shows every dish as a chip in one strip, with nothing to expand', async () => {
    await renderSuspended(KitchenSummary, { props: { items } })
    const list = screen.getByRole('list', { name: 'Tổng món cần làm' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    // Phones scroll the strip sideways instead of pushing the tickets down.
    expect(list.className).toContain('overflow-x-auto')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('on wider screens shows the eight biggest dishes and the rest on demand; phones scroll through all of them', async () => {
    const many = Array.from({ length: 10 }, (_, i) => item(`Món ${i + 1}`, 10 - i))
    await renderSuspended(KitchenSummary, { props: { items: many } })
    const hiddenWhenWide = () => screen.getAllByRole('listitem').filter(li => li.className.includes('@min-[500px]:hidden')).length
    expect(hiddenWhenWide()).toBe(2)
    const toggle = screen.getByRole('button', { name: 'Xem thêm 2 món' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await fireEvent.click(toggle)
    expect(hiddenWhenWide()).toBe(0)
    expect(screen.getByRole('button', { name: 'Thu gọn' }).getAttribute('aria-expanded')).toBe('true')
  })
})
