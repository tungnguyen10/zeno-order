import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import KitchenTicket from '~/components/app/KitchenTicket.vue'

const NOW = Date.parse('2026-12-11T10:00:00Z')
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()
const order = (over: Partial<BoardOrder> = {}): BoardOrder => withCups({
  id: 'o1', publicCode: 'K7M2PQ', orderNumber: '261214-0042', dailyNumber: 42, status: 'NEW', fulfillmentType: 'DINE_IN', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: 'Bàn 05', customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: 'Khách dị ứng đậu phộng',
  totalVnd: 90_000, createdAt: ago(2),
  items: [
    { id: 'i1', name: 'Trà đào', qty: 2, options: ['30% đường', 'Thêm đào'], note: 'ít đá', unitPriceVnd: 25_000, lineTotalVnd: 50_000 },
    { id: 'i2', name: 'Bánh mì', qty: 1, options: [], note: null, unitPriceVnd: 20_000, lineTotalVnd: 20_000 },
    { id: 'i3', name: 'Cà phê sữa', qty: 1, options: [], note: null, unitPriceVnd: 20_000, lineTotalVnd: 20_000 },
    { id: 'i4', name: 'Sinh tố bơ', qty: 3, options: [], note: null, unitPriceVnd: 30_000, lineTotalVnd: 90_000 },
  ],
  ...over,
})

describe('KitchenTicket', () => {
  it('shows the code, the place, every line with options and notes, and the order note', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order(), now: NOW } })
    expect(screen.getByTestId('ticket-number').textContent).toBe('0042')
    expect(screen.getByText('Tại bàn · Bàn 05')).toBeTruthy()
    for (const name of ['Trà đào', 'Bánh mì', 'Cà phê sữa', 'Sinh tố bơ']) expect(screen.getByText(new RegExp(name))).toBeTruthy()
    expect(screen.getByText('30% đường, Thêm đào')).toBeTruthy()
    expect(screen.getByText('Ghi chú: ít đá')).toBeTruthy()
    expect(screen.getByText('Ghi chú đơn: Khách dị ứng đậu phộng')).toBeTruthy()
  })

  it('offers start and finish-now for a new order, and emits the chosen step', async () => {
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: order(), now: NOW } })
    await fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu làm' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Xong luôn' }))
    expect(emitted().advance).toEqual([['PREPARING'], ['READY']])
  })

  it('offers only "Đã xong" for an order in progress and labels it', async () => {
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW } })
    expect(screen.getByText('Đang làm')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Bắt đầu làm' })).toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'Đã xong' }))
    expect(emitted().advance).toEqual([['READY']])
  })

  it.each([
    [2, 'ok', 'Chờ 2 phút'],
    [6, 'warn', 'Chờ 6 phút'],
    [12, 'late', 'Chờ 12 phút'],
  ] as const)('after %i minutes it is %s and says "%s"', async (minutes, level, text) => {
    await renderSuspended(KitchenTicket, { props: { order: order({ createdAt: ago(minutes) }), now: NOW } })
    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByTestId('kitchen-ticket-K7M2PQ').getAttribute('data-wait')).toBe(level)
  })

  it('disables both buttons while the order is being updated', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order(), busy: true, now: NOW } })
    expect((screen.getByRole('button', { name: /Bắt đầu làm/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Xong luôn' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the delivery ward for delivery orders and no buttons for orders already ready', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ status: 'READY', fulfillmentType: 'DELIVERY', tableName: null, deliveryWardName: 'Bến Nghé', deliveryZoneName: 'Quận 1' }), now: NOW } })
    expect(screen.getByText('Giao hàng · Bến Nghé')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('shows the flags next to the place so the cook sees them before starting', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ flags: [{ kind: 'TABLE_MULTI', count: 2 }, { kind: 'LARGE_ORDER' }] }), now: NOW } })
    expect(screen.getByText('Bàn có 2 đơn')).toBeTruthy()
    expect(screen.getByText('Đơn lớn')).toBeTruthy()
  })

  it('has no flag list for an ordinary order', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ flags: [] }), now: NOW } })
    expect(screen.queryByRole('list', { name: 'Cần chú ý' })).toBeNull()
  })
})
