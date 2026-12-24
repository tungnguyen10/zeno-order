import { renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, within } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import KitchenTicket from '~/components/app/KitchenTicket.vue'
import { applyCupDone } from '~/utils/order-board'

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

  it('offers start and finish-whole for a new order, and emits the chosen step', async () => {
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: order(), now: NOW } })
    await fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu làm' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Xong cả đơn' }))
    expect(emitted().advance).toEqual([['PREPARING'], ['READY']])
  })

  it('offers only "Xong cả đơn" for an order in progress and labels it', async () => {
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW } })
    expect(screen.getByText('Đang làm')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Bắt đầu làm' })).toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'Xong cả đơn' }))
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
    expect((screen.getByRole('button', { name: 'Xong cả đơn' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('holds the cups of an order in progress while it is being updated', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), busy: true, now: NOW } })
    // Cups wait too: the order is about to change under them.
    for (const cup of screen.getAllByRole('checkbox')) expect((cup as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a waiting order as a plain list with its cup count: cups are ticked once it is started', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order(), now: NOW } })
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.getByTestId('ticket-cups').textContent).toBe('7 ly')
    expect(screen.getByText(/Bánh mì/)).toBeTruthy()
    expect(screen.getByText('Ghi chú: ít đá')).toBeTruthy()
    // Labels come with starting the order (auto-print) or from the in-progress card.
    expect(screen.queryByRole('button', { name: 'In tem' })).toBeNull()
  })

  it('uses a neutral strip for a fresh order: green belongs to the "Xong" column', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order(), now: NOW } })
    const strip = screen.getByTestId('ticket-strip')
    expect(strip.className).toContain('bg-(--zeno-surface-inset)')
    expect(strip.className).not.toMatch(/emerald|success/)
  })

  it.each([
    [6, 'bg-amber-300'],
    [12, 'bg-red-600'],
  ] as const)('colours the whole header strip after %i minutes', async (minutes, colour) => {
    await renderSuspended(KitchenTicket, { props: { order: order({ createdAt: ago(minutes) }), now: NOW } })
    const strip = screen.getByTestId('ticket-strip')
    expect(strip.className).toContain(colour)
    expect(strip.textContent).toContain(`Chờ ${minutes} phút`)
  })

  it('keeps every line, option and note in the compact layout, only tighter', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW, compact: true } })
    expect(screen.getByTestId('kitchen-ticket-K7M2PQ').getAttribute('data-density')).toBe('compact')
    expect(screen.getByText(/30% đường, Thêm đào/)).toBeTruthy()
    expect(screen.getByText('Ghi chú: ít đá')).toBeTruthy()
    expect(screen.getByText('Ghi chú đơn: Khách dị ứng đậu phộng')).toBeTruthy()
    expect(screen.getByText('Tại bàn · Bàn 05')).toBeTruthy()
    expect(screen.getAllByRole('checkbox')).toHaveLength(7)
  })

  it('shows the delivery ward for delivery orders and no buttons for orders already ready', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ status: 'READY', fulfillmentType: 'DELIVERY', tableName: null, deliveryWardName: 'Bến Nghé', deliveryZoneName: 'Quận 1' }), now: NOW } })
    expect(screen.getByText('Giao hàng · Bến Nghé')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    // Its cups still show, all done, but cannot be unticked from here.
    const cups = screen.getAllByRole('checkbox') as HTMLButtonElement[]
    expect(cups.every(cup => cup.getAttribute('aria-checked') === 'true' && cup.disabled)).toBe(true)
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

describe('KitchenTicket cups', () => {
  const cupState = () => screen.getAllByRole('checkbox').map(cup => [cup.getAttribute('aria-label'), cup.getAttribute('aria-checked')])

  it('gives every cup its own box, numbered across the order, with a name that says the code, dish and state', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW } })
    expect(cupState()).toEqual([
      ['Ly 0042-1, Trà đào, chưa xong', 'false'],
      ['Ly 0042-2, Trà đào, chưa xong', 'false'],
      ['Ly 0042-3, Bánh mì, chưa xong', 'false'],
      ['Ly 0042-4, Cà phê sữa, chưa xong', 'false'],
      ['Ly 0042-5, Sinh tố bơ, chưa xong', 'false'],
      ['Ly 0042-6, Sinh tố bơ, chưa xong', 'false'],
      ['Ly 0042-7, Sinh tố bơ, chưa xong', 'false'],
    ])
    expect(screen.getByTestId('ticket-cups').textContent).toBe('0/7 ly xong')
    // Several cups: boxes showing the cup number, grouped under the dish.
    const peach = within(screen.getByRole('group', { name: 'Các ly Trà đào' })).getAllByRole('checkbox')
    expect(peach.map(cup => cup.textContent?.trim())).toEqual(['1', '2'])
  })

  it('makes the whole line the box when the line has a single cup', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW } })
    const bread = screen.getByRole('checkbox', { name: 'Ly 0042-3, Bánh mì, chưa xong' })
    expect(bread.textContent).toContain('Bánh mì')
    expect(screen.queryByRole('group', { name: 'Các ly Bánh mì' })).toBeNull()
  })

  it('asks to tick an open cup and to untick a done one', async () => {
    const done = applyCupDone(order({ status: 'PREPARING' }), 1, true)
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: done, now: NOW } })
    expect(screen.getByTestId('ticket-cups').textContent).toBe('1/7 ly xong')
    const first = screen.getByRole('checkbox', { name: 'Ly 0042-1, Trà đào, đã xong' })
    expect(first.getAttribute('aria-checked')).toBe('true')
    await fireEvent.click(first)
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Ly 0042-2, Trà đào, chưa xong' }))
    await fireEvent.click(screen.getByRole('checkbox', { name: /Bánh mì/ }))
    expect(emitted().tickCup).toEqual([[1, false], [2, true], [3, true]])
  })

  it('marks a done cup with a tick and a strike-through, not colour alone', async () => {
    const done = applyCupDone(order({ status: 'PREPARING' }), 1, true)
    await renderSuspended(KitchenTicket, { props: { order: done, now: NOW } })
    const first = screen.getByRole('checkbox', { name: /0042-1/ })
    expect(first.querySelector('.line-through')).toBeTruthy()
    expect(first.querySelector('[class*="i-lucide-check"], .iconify')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: /0042-2/ }).querySelector('.line-through')).toBeNull()
  })

  it('passes a second tap on a cup still waiting for the server along, and holds the order buttons meanwhile', async () => {
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW, busyCups: new Set(['o1#2']) } })
    const pending = screen.getByRole('checkbox', { name: /0042-2/ })
    expect(pending.getAttribute('aria-busy')).toBe('true')
    // The board queues it (last tap wins), so a mistaken tick can be undone at once.
    await fireEvent.click(pending)
    await fireEvent.click(screen.getByRole('checkbox', { name: /0042-1/ }))
    expect(emitted().tickCup).toEqual([[2, true], [1, true]])
    expect((screen.getByRole('button', { name: 'Xong cả đơn' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps the order buttons usable when the pending cup belongs to another order', async () => {
    await renderSuspended(KitchenTicket, { props: { order: order(), now: NOW, busyCups: new Set(['other#1']) } })
    expect((screen.getByRole('button', { name: 'Xong cả đơn' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('KitchenTicket labels', () => {
  it('offers printing and reprinting labels apart from the cup boxes', async () => {
    const { emitted } = await renderSuspended(KitchenTicket, { props: { order: order({ status: 'PREPARING' }), now: NOW } })
    await fireEvent.click(screen.getByRole('button', { name: 'In tem' }))
    await fireEvent.click(screen.getByRole('button', { name: 'In lại tem' }))
    expect(emitted().printLabels).toEqual([[]])
    expect(emitted().reprintLabels).toEqual([[]])
    expect(emitted().tickCup).toBeUndefined()
  })
})
