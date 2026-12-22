import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { screen, waitFor, within } from '@testing-library/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { BoardOrder } from '#shared/types/orders'
import { withCups, type LooseBoardOrder } from '../../support/board-fixtures'
import KitchenTvPage from '~/pages/app/kitchen/tv.vue'
import { fakeBoardServer } from '../../support/kitchen-server'

const mocks = vi.hoisted(() => ({
  server: null as null | ReturnType<typeof import('../../support/kitchen-server').fakeBoardServer>,
  tick: null as null | (() => unknown),
  pausedUntil: null as string | null,
}))
const activeStore = ref<{ id: string, name: string, role: string, isAcceptingOrders: boolean } | null>(null)
mockNuxtImport('useApi', () => () => (url: string, options?: never) => {
  if (/^\/api\/stores\/[^/]+$/.test(url)) return Promise.resolve({ pausedUntil: mocks.pausedUntil })
  return mocks.server!.api(url, options)
})
mockNuxtImport('useActiveStore', () => () => ({ activeStore }))
mockNuxtImport('useVisiblePolling', () => (task: () => unknown, opts: { intervalMs: number }) => { if (opts.intervalMs === 5000) mocks.tick = task })
mockNuxtImport('useScreenWakeLock', () => () => undefined)

const order = (id: string, status: BoardOrder['status'], minutesAgo: number, over: Partial<LooseBoardOrder> = {}): BoardOrder => withCups({
  id, publicCode: id.toUpperCase().padEnd(6, '0'), orderNumber: '261214-0042', dailyNumber: 42, status, fulfillmentType: 'DINE_IN', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: 'Bàn 1', customerName: 'Chị Lan', customerPhone: '0901234567', address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10_000,
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  items: [{ id: `${id}-1`, name: 'Trà đào', qty: 2, options: ['L'], note: null, unitPriceVnd: 5000, lineTotalVnd: 10_000 }],
  ...over,
})

beforeEach(() => {
  activeStore.value = { id: 's1', name: 'Trà Sữa Mây', role: 'STAFF', isAcceptingOrders: true }
  mocks.pausedUntil = null
})
afterEach(() => vi.useRealTimers())

describe('kitchen TV page', { timeout: 30_000 }, () => {
  it('shows the three lanes with their counts, each order in the lane of its step', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2), order('b', 'PREPARING', 11), order('c', 'NEW', 6), order('d', 'READY', 20)])
    await renderSuspended(KitchenTvPage)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Trà Sữa Mây')
    const waiting = await screen.findByTestId('tv-lane-waiting')
    const shown = (lane: HTMLElement) => within(lane).queryAllByTestId(/^tv-(ticket|done)-[A-Z0-9]{6}$/).filter(el => !el.closest('[data-tv-offpage]')).map(el => el.getAttribute('data-testid'))
    expect(shown(waiting)).toEqual(['tv-ticket-C00000', 'tv-ticket-A00000'])
    expect(shown(screen.getByTestId('tv-lane-doing'))).toEqual(['tv-ticket-B00000'])
    expect(shown(screen.getByTestId('tv-lane-done'))).toEqual(['tv-done-D00000'])
    for (const [lane, name, count] of [['waiting', 'Chờ làm', '2'], ['doing', 'Đang làm', '1'], ['done', 'Xong', '1']] as const) {
      expect(within(screen.getByTestId(`tv-lane-${lane}`)).getByRole('heading', { level: 2 }).textContent).toContain(name)
      expect(screen.getByTestId(`tv-lane-${lane}-count`).textContent?.trim()).toBe(count)
    }
    expect(screen.getByTestId('tv-ticket-B00000').getAttribute('data-wait')).toBe('late')
    expect(screen.getByTestId('tv-ticket-C00000').getAttribute('data-wait')).toBe('warn')
  })

  it('shows only orders done in the last 15 minutes and counts the older ones', async () => {
    const readyAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    mocks.server = fakeBoardServer([order('d', 'READY', 30, { readyAt: readyAgo(2) }), order('e', 'READY', 40, { readyAt: readyAgo(16) })])
    await renderSuspended(KitchenTvPage)
    const lane = await screen.findByTestId('tv-lane-done')
    await waitFor(() => expect(within(lane).queryAllByTestId(/^tv-done-/).map(el => el.getAttribute('data-testid'))).toEqual(['tv-done-D00000']))
    expect(screen.getByTestId('tv-lane-done-note').textContent).toBe('+1 đơn xong hơn 15 phút')
  })

  it('is view-only: no buttons, links, tabs or checkboxes', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2), order('b', 'PREPARING', 11), order('d', 'READY', 20, { fulfillmentType: 'PICKUP', tableName: null })])
    await renderSuspended(KitchenTvPage)
    await screen.findByTestId('tv-ticket-B00000')
    const tv = screen.getByTestId('kitchen-tv')
    expect(within(tv).queryAllByRole('button')).toEqual([])
    expect(within(tv).queryAllByRole('link')).toEqual([])
    expect(within(tv).queryAllByRole('tab')).toEqual([])
    expect(within(tv).queryAllByRole('checkbox')).toEqual([])
  })

  it('shows the call number, place, items with options, notes and cup progress; never the guest name or phone', async () => {
    mocks.server = fakeBoardServer([
      order('b', 'PREPARING', 3, { notes: 'Khách dị ứng đậu phộng', dailyNumber: 7, items: [
        { id: 'b-1', name: 'Trà đào', qty: 2, options: ['L', 'Thạch đào'], note: 'Ít đá', unitPriceVnd: 5000, lineTotalVnd: 10_000 },
        { id: 'b-2', name: 'Bánh flan', qty: 1, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 5000 },
      ] }),
    ])
    await renderSuspended(KitchenTvPage)
    const ticket = await screen.findByTestId('tv-ticket-B00000')
    expect(within(ticket).getByTestId('tv-ticket-number').textContent).toBe('0007')
    expect(ticket.textContent).toContain('Tại bàn')
    expect(ticket.textContent).toContain('L, Thạch đào')
    expect(ticket.textContent).toContain('Ghi chú: Ít đá')
    expect(ticket.textContent).toContain('Ghi chú đơn: Khách dị ứng đậu phộng')
    expect(within(ticket).getByTestId('tv-ticket-cups').textContent).toBe('0/3 ly')
    const screenText = screen.getByTestId('kitchen-tv').textContent
    expect(screenText).not.toContain('Chị Lan')
    expect(screenText).not.toContain('0901234567')
  })

  it('a new order shows its cup count, not progress', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 1)])
    await renderSuspended(KitchenTvPage)
    const ticket = await screen.findByTestId('tv-ticket-A00000')
    expect(within(ticket).getByTestId('tv-ticket-cups').textContent).toBe('2 ly')
  })

  it('follows what the tablet does on the next refresh', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenTvPage)
    await screen.findByTestId('tv-ticket-A00000')
    expect(screen.getByTestId('tv-lane-doing-count').textContent?.trim()).toBe('0')
    // Staff start the order on the tablet; the TV picks it up on its next poll.
    mocks.server.orderOf('a')!.status = 'PREPARING'
    await mocks.tick!()
    await waitFor(() => expect(screen.getByTestId('tv-lane-doing-count').textContent?.trim()).toBe('1'))
    expect(screen.getByTestId('tv-lane-waiting-count').textContent?.trim()).toBe('0')
  })

  it('says when each lane is empty', async () => {
    mocks.server = fakeBoardServer([])
    await renderSuspended(KitchenTvPage)
    expect(await screen.findByText('Chưa có đơn mới')).toBeTruthy()
    expect(screen.getByText('Chưa có đơn đang làm')).toBeTruthy()
    expect(screen.getByText('Chưa có đơn xong')).toBeTruthy()
  })

  it('shows when the shop has paused taking orders', async () => {
    mocks.pausedUntil = new Date(Date.now() + 20 * 60_000).toISOString()
    mocks.server = fakeBoardServer([])
    await renderSuspended(KitchenTvPage)
    expect(await screen.findByText(/^Tạm ngưng nhận đơn đến \d\d:\d\d$/)).toBeTruthy()
  })
})
