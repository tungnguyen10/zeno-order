import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import AppOrderCard from '~/components/app/OrderCard.vue'
import { applyCupDone } from '~/utils/order-board'

const order = (over: Partial<BoardOrder> = {}): BoardOrder => withCups({
  id: 'o1', publicCode: 'K7M2PQ', orderNumber: '261214-0042', dailyNumber: 42, status: 'NEW', fulfillmentType: 'PICKUP', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID',
  latePayment: false, tableName: null, customerName: 'Lan', customerPhone: '0901234567', address: null, deliveryZoneName: null, deliveryWardName: null, notes: 'Ít đá',
  totalVnd: 50_000, createdAt: new Date().toISOString(),
  items: [{ id: 'i1', name: 'Trà đào', qty: 2, options: ['30% đường', 'Thêm đào'], note: null, unitPriceVnd: 25_000, lineTotalVnd: 50_000 }],
  ...over,
})

describe('AppOrderCard', () => {
  it('shows code, items with options, total and customer', async () => {
    await renderSuspended(AppOrderCard, { props: { order: order(), now: Date.now() } })
    expect(screen.getByTestId('order-number').textContent).toBe('0042')
    expect(screen.getByText(/Trà đào/)).toBeTruthy()
    expect(screen.getByText(/30% đường/)).toBeTruthy()
    expect(screen.getByText('50.000đ')).toBeTruthy()
    expect(screen.getByText(/Lan/)).toBeTruthy()
    expect(screen.getByText('Chưa thu')).toBeTruthy()
  })

  it('has one primary action and a cash button for unpaid COD; both emit', async () => {
    const { emitted } = await renderSuspended(AppOrderCard, { props: { order: order(), now: Date.now() } })
    await fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu làm' }))
    await fireEvent.click(screen.getByRole('button', { name: /Đã thu tiền mặt/ }))
    expect(emitted().advance).toEqual([['PREPARING']])
    expect(emitted().markPaid).toHaveLength(1)
  })

  it.each([
    ['NEW', 'PICKUP', 'Bắt đầu làm'],
    ['PREPARING', 'DINE_IN', 'Đã xong'],
    ['READY', 'DELIVERY', 'Đi giao'],
    ['DELIVERING', 'DELIVERY', 'Đã giao xong'],
  ] as const)('%s / %s shows "%s"', async (status, fulfillmentType, label) => {
    await renderSuspended(AppOrderCard, { props: { order: order({ status, fulfillmentType, paymentStatus: 'PAID' }), now: Date.now() } })
    expect(screen.getByRole('button', { name: label })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Đã thu tiền mặt/ })).toBeNull()
  })

  it('has no action buttons for AWAITING_PAYMENT (system-owned) or finished orders', async () => {
    await renderSuspended(AppOrderCard, {
      props: { order: order({ status: 'AWAITING_PAYMENT', paymentMethod: 'BANK_QR', paymentStatus: 'PENDING' }), now: Date.now() },
    })
    expect(screen.queryByRole('button', { name: 'Bắt đầu làm' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Đã thu tiền mặt/ })).toBeNull()
    expect(screen.getByText('Chờ chuyển khoản')).toBeTruthy()
  })

  it('disables the actions while busy and opens the detail from the info area', async () => {
    const { emitted } = await renderSuspended(AppOrderCard, { props: { order: order(), busy: true, now: Date.now() } })
    expect((screen.getByRole('button', { name: 'Bắt đầu làm' }) as HTMLButtonElement).disabled).toBe(true)
    await fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết đơn 0042/ }))
    expect(emitted().open).toHaveLength(1)
  })

  it('shows the dine-in table name', async () => {
    await renderSuspended(AppOrderCard, { props: { order: order({ fulfillmentType: 'DINE_IN', tableName: 'Bàn 05' }), now: Date.now() } })
    expect(screen.getByText(/Bàn 05/)).toBeTruthy()
  })

  it('shows the delivery ward, falling back to the zone name', async () => {
    const { unmount } = await renderSuspended(AppOrderCard, { props: { order: order({ fulfillmentType: 'DELIVERY', deliveryZoneName: 'Trung tâm', deliveryWardName: 'Phường Bến Thành' }), now: Date.now() } })
    expect(screen.getByText(/Giao hàng · Phường Bến Thành/)).toBeTruthy()
    unmount()
    await renderSuspended(AppOrderCard, { props: { order: order({ fulfillmentType: 'DELIVERY', deliveryZoneName: 'Quận 1', deliveryWardName: null }), now: Date.now() } })
    expect(screen.getByText(/Giao hàng · Quận 1/)).toBeTruthy()
  })

  describe('collect cash and complete', () => {
    const atLastStep = (over: Partial<BoardOrder> = {}) => order({ status: 'READY', fulfillmentType: 'PICKUP', ...over })

    it('offers one tap that collects the total and completes, plus a way to complete without collecting', async () => {
      const { emitted } = await renderSuspended(AppOrderCard, { props: { order: atLastStep(), now: Date.now() } })
      await fireEvent.click(screen.getByRole('button', { name: /Thu 50\.000đ · Khách đã nhận/ }))
      await fireEvent.click(screen.getByRole('button', { name: /Khách đã nhận \(chưa thu\)/ }))
      expect(emitted().advance).toEqual([['COMPLETED', true], ['COMPLETED']])
      expect(screen.queryByRole('button', { name: /Đã thu tiền mặt/ })).toBeNull()
    })

    it('collects on delivery completion too', async () => {
      await renderSuspended(AppOrderCard, { props: { order: order({ status: 'DELIVERING', fulfillmentType: 'DELIVERY' }), now: Date.now() } })
      expect(screen.getByRole('button', { name: /Thu 50\.000đ · Đã giao xong/ })).toBeTruthy()
    })

    it.each([
      ['an order that is already paid', { paymentStatus: 'PAID' as const }],
      ['a bank transfer order', { paymentMethod: 'BANK_QR' as const, paymentStatus: 'PAID' as const }],
    ])('does not offer it for %s', async (_label, over) => {
      await renderSuspended(AppOrderCard, { props: { order: atLastStep(over), now: Date.now() } })
      expect(screen.queryByRole('button', { name: /^Thu / })).toBeNull()
      expect(screen.queryByRole('button', { name: /chưa thu/ })).toBeNull()
      expect(screen.getByRole('button', { name: 'Khách đã nhận' })).toBeTruthy()
    })

    it('keeps the separate cash button on steps that do not complete the order', async () => {
      await renderSuspended(AppOrderCard, { props: { order: order({ status: 'PREPARING' }), now: Date.now() } })
      expect(screen.queryByRole('button', { name: /^Thu / })).toBeNull()
      expect(screen.getByRole('button', { name: /Đã thu tiền mặt/ })).toBeTruthy()
    })

    it('disables both buttons while busy', async () => {
      await renderSuspended(AppOrderCard, { props: { order: atLastStep(), busy: true, now: Date.now() } })
      expect((screen.getByRole('button', { name: /Thu 50\.000đ/ }) as HTMLButtonElement).disabled).toBe(true)
      expect((screen.getByRole('button', { name: /chưa thu/ }) as HTMLButtonElement).disabled).toBe(true)
    })
  })

  it('shows warning badges for flagged orders, and none for ordinary ones', async () => {
    const { unmount } = await renderSuspended(AppOrderCard, { props: { order: order(), now: Date.now() } })
    expect(screen.queryByRole('list', { name: 'Cần chú ý' })).toBeNull()
    unmount()
    await renderSuspended(AppOrderCard, {
      props: { order: order({ flags: [{ kind: 'TABLE_MULTI', count: 3 }, { kind: 'PHONE_CANCELS', count: 2 }, { kind: 'LARGE_ORDER' }] }), now: Date.now() },
    })
    const flags = screen.getByRole('list', { name: 'Cần chú ý' })
    expect(Array.from(flags.querySelectorAll('[role="listitem"]')).map(li => li.textContent?.trim())).toEqual(['Bàn có 3 đơn', 'SĐT đã hủy 2 lần', 'Đơn lớn'])
  })

  it('shows the full order number and who cancelled on a closed order', async () => {
    await renderSuspended(AppOrderCard, { props: { order: order({ status: 'CANCELLED', cancelledBy: 'GUEST_EDIT' }), now: Date.now() } })
    expect(screen.getByTestId('order-number').textContent).toBe('261214-0042')
    expect(screen.getByTestId('cancelled-badge').textContent?.trim()).toBe('ĐÃ HỦY · Khách sửa đơn')
  })

  it('grows the call number past 9999 instead of truncating it', async () => {
    await renderSuspended(AppOrderCard, { props: { order: order({ dailyNumber: 10000 }), now: Date.now() } })
    expect(screen.getByTestId('order-number').textContent).toBe('10000')
    expect(screen.queryByTestId('cancelled-badge')).toBeNull()
  })

  it('offers "Gọi lại số" only on a ready pickup order, and locks it while cooling down', async () => {
    const { emitted, rerender } = await renderSuspended(AppOrderCard, { props: { order: order({ status: 'READY' }), now: Date.now() } })
    await fireEvent.click(screen.getByRole('button', { name: 'Gọi lại số 0042' }))
    expect(emitted().call).toHaveLength(1)
    await rerender({ order: order({ status: 'READY' }), now: Date.now(), callLocked: true })
    expect((screen.getByRole('button', { name: 'Gọi lại số 0042' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('has no "Gọi lại số" for dine-in or orders not ready yet', async () => {
    await renderSuspended(AppOrderCard, { props: { order: order({ status: 'READY', fulfillmentType: 'DINE_IN', tableName: 'Bàn 1' }), now: Date.now() } })
    expect(screen.queryByRole('button', { name: /Gọi lại số/ })).toBeNull()
  })

  it('shows the cup progress on an order in progress, and nowhere else', async () => {
    const { rerender } = await renderSuspended(AppOrderCard, { props: { order: applyCupDone(order({ status: 'PREPARING' }), 1, true), now: Date.now() } })
    expect(screen.getByTestId('order-cups').textContent).toBe('1/2 ly xong')
    for (const status of ['NEW', 'READY', 'COMPLETED'] as const) {
      await rerender({ order: order({ status }), now: Date.now() })
      expect(screen.queryByTestId('order-cups')).toBeNull()
    }
  })
})
