import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Detail from '~/components/app/OrderDetailSlideover.vue'
import type { OrderDetailResponse } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import { applyCupDone } from '~/utils/order-board'
const { api } = vi.hoisted(() => ({ api: vi.fn() }))
mockNuxtImport('useApi', () => () => api)
function withItems(status: OrderDetailResponse['order']['status'], doneCups: number[] = []): OrderDetailResponse {
  const base = detail('o1')
  const { cupsDone: _done, cupsTotal: _total, ...rest } = base.order
  let order = withCups({
    ...rest,
    status,
    items: [
      { id: 'i1', name: 'Trà đào', qty: 2, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 10_000 },
      { id: 'i2', name: 'Bạc xỉu', qty: 1, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 5000 },
    ],
  })
  for (const cupNo of doneCups) order = applyCupDone(order, cupNo, true)
  return { ...base, order }
}
function detail(id: string): OrderDetailResponse {
  return { order: withCups({ id, publicCode: id, orderNumber: id, dailyNumber: 42, status: 'NEW', fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false, tableName: null, customerName: null, customerPhone: '0912345678', address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10000, createdAt: new Date().toISOString(), items: [] }), events: [], payment: null, customer: null }
}
beforeEach(() => api.mockReset())
describe('order details', () => {
  it('ignores a slow previous order response after opening a different order', async () => {
    let resolve!: (value: OrderDetailResponse) => void
    api.mockReturnValueOnce(new Promise<OrderDetailResponse>((yes) => { resolve = yes })).mockResolvedValueOnce(detail('second'))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'first', role: 'OWNER' } })
    await wrapper.setProps({ orderId: 'second' })
    await flushPromises()
    resolve(detail('first'))
    await flushPromises()
    expect(document.body.textContent).toContain('Đơn second')
    expect(document.body.textContent).not.toContain('Đơn first')
    wrapper.unmount()
  })

  it('lists every cup with its code and whether it is done, and the progress of an order in progress', async () => {
    api.mockResolvedValueOnce(withItems('PREPARING', [2]))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'o1', role: 'OWNER' } })
    await flushPromises()
    const cup = (n: number) => document.body.querySelector(`[data-testid="detail-cup-${n}"]`)?.textContent?.replace(/\s+/g, ' ').trim()
    expect(document.body.querySelector('[data-testid="detail-cups"]')?.textContent).toBe('1/3 ly xong')
    expect([cup(1), cup(2), cup(3)]).toEqual(['0042-1 chưa xong', '0042-2 đã xong', '0042-3 chưa xong'])
    expect(document.body.querySelector('[aria-label="Ly Trà đào"]')?.children).toHaveLength(2)
    wrapper.unmount()
  })

  it('shows every cup done once the order is ready, without the progress line', async () => {
    api.mockResolvedValueOnce(withItems('READY'))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'o1', role: 'OWNER' } })
    await flushPromises()
    expect(document.body.querySelector('[data-testid="detail-cups"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="detail-cup-3"]')?.textContent).toContain('đã xong')
    wrapper.unmount()
  })

  it.each(['CANCELLED', 'AWAITING_PAYMENT'] as const)('lists no cups for a %s order', async (status) => {
    api.mockResolvedValueOnce(withItems(status))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'o1', role: 'OWNER' } })
    await flushPromises()
    expect(document.body.textContent).toContain('Trà đào')
    expect(document.body.querySelector('[data-testid^="detail-cup-"]')).toBeNull()
    wrapper.unmount()
  })

  it.each(['READY', 'COMPLETED', 'PREPARING'] as const)('offers "In tem" and "In lại tem" for a %s order', async (status) => {
    api.mockResolvedValueOnce(withItems(status))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'o1', role: 'OWNER' } })
    await flushPromises()
    const buttons = [...document.body.querySelectorAll('button')].map(b => b.textContent?.trim())
    expect(buttons).toContain('In tem')
    expect(buttons).toContain('In lại tem')
    wrapper.unmount()
  })

  it.each(['CANCELLED', 'AWAITING_PAYMENT'] as const)('has no label buttons for a %s order', async (status) => {
    api.mockResolvedValueOnce(withItems(status))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'o1', role: 'OWNER' } })
    await flushPromises()
    const buttons = [...document.body.querySelectorAll('button')].map(b => b.textContent?.trim())
    expect(buttons).not.toContain('In tem')
    expect(buttons).not.toContain('In lại tem')
    wrapper.unmount()
  })

  it('opens the reprint sheet from the detail', async () => {
    api.mockResolvedValueOnce(withItems('READY'))
    const wrapper = await mountSuspended(Detail, { props: { storeId: 's1', orderId: 'o1', role: 'OWNER' } })
    await flushPromises()
    const reprint = [...document.body.querySelectorAll('button')].find(b => b.textContent?.trim() === 'In lại tem')!
    reprint.click()
    await flushPromises()
    await vi.waitFor(() => expect(document.body.querySelector('[data-testid="reprint-sheet"]')).toBeTruthy())
    expect(document.body.textContent).toContain('In lại tất cả 3 tem')
    wrapper.unmount()
  })
})
