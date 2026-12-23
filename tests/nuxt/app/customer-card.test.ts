import { renderSuspended } from '@nuxt/test-utils/runtime'
import { screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import type { CustomerSummary } from '#shared/types/orders'
import AppCustomerCard from '~/components/app/CustomerCard.vue'

const customer = (over: Partial<CustomerSummary> = {}): CustomerSummary => ({
  id: 'c1', name: 'Lan', phone: '0912345678', orderCount: 5, completedCount: 4, totalSpentVnd: 280_000,
  firstOrderAt: '2026-11-02T03:00:00Z', lastOrderAt: '2026-12-13T10:00:00Z', ...over,
})

describe('AppCustomerCard', () => {
  it('shows a returning customer with this store\'s history and spend', async () => {
    await renderSuspended(AppCustomerCard, { props: { customer: customer() } })
    const card = screen.getByTestId('customer-card')
    expect(card.textContent).toContain('Khách quen · Lan')
    expect(card.textContent).toContain('5 đơn · lần đầu 02/11/2026 · gần nhất 13/12/2026')
    expect(card.textContent).toMatch(/Đã hoàn tất 4 đơn · đã chi 280\.000/)
  })

  it('does not call a first-time customer a regular', async () => {
    await renderSuspended(AppCustomerCard, { props: { customer: customer({ orderCount: 1, completedCount: 0, totalSpentVnd: 0, lastOrderAt: '2026-11-02T03:00:00Z' }) } })
    const card = screen.getByTestId('customer-card')
    expect(card.textContent).toContain('Khách hàng · Lan')
    expect(card.textContent).toContain('1 đơn · lần đầu 02/11/2026')
    expect(card.textContent).not.toContain('gần nhất')
  })

  it('handles a customer whose only order here was cancelled', async () => {
    await renderSuspended(AppCustomerCard, { props: { customer: customer({ name: null, orderCount: 0, completedCount: 0, totalSpentVnd: 0, firstOrderAt: null, lastOrderAt: null }) } })
    expect(screen.getByTestId('customer-card').textContent).toContain('Chưa có đơn nào khác ở quán')
  })
})
