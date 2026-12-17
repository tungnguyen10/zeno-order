import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import KitchenPage from '~/pages/app/kitchen.vue'
import { fakeBoardServer } from '../../support/kitchen-server'

const mocks = vi.hoisted(() => ({
  server: null as null | ReturnType<typeof import('../../support/kitchen-server').fakeBoardServer>,
  tick: null as null | (() => unknown),
  toast: vi.fn(),
}))
const activeStore = ref<{ id: string, role: string, isAcceptingOrders: boolean } | null>({ id: 's1', role: 'STAFF', isAcceptingOrders: true })
mockNuxtImport('useApi', () => () => (...args: [string, never]) => mocks.server!.api(...args))
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))
mockNuxtImport('useActiveStore', () => () => ({ activeStore }))
mockNuxtImport('useVisiblePolling', () => (task: () => unknown, opts: { intervalMs: number }) => { if (opts.intervalMs === 5000) mocks.tick = task })
mockNuxtImport('useScreenWakeLock', () => () => undefined)

const order = (id: string, status: BoardOrder['status'], minutesAgo: number, over: Partial<BoardOrder> = {}): BoardOrder => withCups({
  id, publicCode: id.toUpperCase().padEnd(6, '0'), orderNumber: '261214-0042', dailyNumber: 42, status, fulfillmentType: 'DINE_IN', paymentMethod: 'PAY_ON_RECEIPT', paymentStatus: 'UNPAID', latePayment: false,
  tableName: 'Bàn 1', customerName: null, customerPhone: null, address: null, deliveryZoneName: null, deliveryWardName: null, notes: null, totalVnd: 10_000,
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  items: [{ id: `${id}-1`, name: 'Trà đào', qty: 2, options: [], note: null, unitPriceVnd: 5000, lineTotalVnd: 10_000 }],
  ...over,
})

beforeEach(() => {
  clearNuxtState('zeno:focus-mode')
  activeStore.value = { id: 's1', role: 'STAFF', isAcceptingOrders: true }
  mocks.toast.mockReset()
})

describe('kitchen page', { timeout: 30_000 }, () => {
  it('shows one h1, the total to make, and the tickets with the longest wait first', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2), order('b', 'PREPARING', 11)])
    await renderSuspended(KitchenPage)
    expect(screen.getByRole('heading', { level: 1, name: 'Bếp' })).toBeTruthy()
    const tickets = await screen.findAllByTestId(/^kitchen-ticket-/)
    expect(tickets.map(t => t.getAttribute('data-testid'))).toEqual(['kitchen-ticket-B00000', 'kitchen-ticket-A00000'])
    expect(tickets[0]!.getAttribute('data-wait')).toBe('late')
    expect(screen.getByText('4 phần')).toBeTruthy()
  })

  it('shows the empty state when nothing is waiting', async () => {
    mocks.server = fakeBoardServer([order('d', 'READY', 30)])
    await renderSuspended(KitchenPage)
    expect(await screen.findByText('Bếp đang trống')).toBeTruthy()
  })

  it('moves a ticket along when staff taps the button, and keeps it on screen as in progress', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenPage)
    await fireEvent.click(await screen.findByRole('button', { name: 'Bắt đầu làm' }))
    await waitFor(() => expect(screen.getByText('Đang làm')).toBeTruthy())
    expect(mocks.server.patches).toEqual([{ id: 'a', body: { expectedStatus: 'NEW', nextStatus: 'PREPARING' } }])
    await fireEvent.click(screen.getByRole('button', { name: 'Xong cả đơn' }))
    await waitFor(() => expect(screen.getByText('Bếp đang trống')).toBeTruthy())
  })

  it('ticks cups one by one: progress and "Cần làm" follow, and the last cup finishes the order', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenPage)
    expect(await screen.findByText('0/2 ly xong')).toBeTruthy()
    expect(screen.getByText('2 phần')).toBeTruthy()

    await fireEvent.click(screen.getByRole('checkbox', { name: 'Ly 0042-1, Trà đào, chưa xong' }))
    await waitFor(() => expect(screen.getByText('1/2 ly xong')).toBeTruthy())
    expect(screen.getByRole('checkbox', { name: 'Ly 0042-1, Trà đào, đã xong' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('1 phần')).toBeTruthy()
    // The first tick started the order.
    await waitFor(() => expect(screen.getByText('Đang làm')).toBeTruthy())
    expect(mocks.server.statusOf('a')).toBe('PREPARING')

    await fireEvent.click(screen.getByRole('checkbox', { name: 'Ly 0042-2, Trà đào, chưa xong' }))
    await waitFor(() => expect(screen.getByText('Bếp đang trống')).toBeTruthy())
    expect(mocks.server.statusOf('a')).toBe('READY')
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đơn 0042 đã xong' }))
  })

  it('offers the sold-out sheet and the sound toggle', async () => {
    mocks.server = fakeBoardServer([])
    await renderSuspended(KitchenPage)
    expect(screen.getByRole('button', { name: 'Hết món' })).toBeTruthy()
    const sound = screen.getByRole('button', { name: 'Tắt âm báo đơn mới' })
    await fireEvent.click(sound)
    expect(screen.getByRole('button', { name: 'Bật âm báo đơn mới' })).toBeTruthy()
  })

  it('switches to full screen and back, and tells assistive tech which state it is in', async () => {
    mocks.server = fakeBoardServer([])
    await renderSuspended(KitchenPage)
    const enter = screen.getByRole('button', { name: 'Toàn màn hình' })
    expect(enter.getAttribute('aria-pressed')).toBe('false')
    await fireEvent.click(enter)
    const leave = await screen.findByRole('button', { name: 'Thoát toàn màn hình' })
    expect(leave.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(leave)
    expect(await screen.findByRole('button', { name: 'Toàn màn hình' })).toBeTruthy()
  })

  it('lets staff pause ordering from the sheet, then resume from the alert', async () => {
    mocks.server = fakeBoardServer([])
    let pausedUntil: string | null = null
    const inner = mocks.server.api.getMockImplementation()!
    mocks.server.api.mockImplementation(async (url, options) => {
      if (url === '/api/stores/s1/pause') {
        pausedUntil = options?.body?.minutes ? new Date(Date.now() + 30 * 60_000).toISOString() : null
        return { pausedUntil } as never
      }
      if (url === '/api/stores/s1') return { id: 's1', pausedUntil } as never
      return inner(url, options)
    })
    // The real drawer keeps animating out and hides the page behind it from the accessibility tree.
    const sheet = { ZSheet: { props: ['open', 'title'], template: '<div v-if="open" role="dialog" :aria-label="title"><slot /><slot name="footer" /></div>' } }
    await renderSuspended(KitchenPage, { global: { stubs: sheet } })
    await fireEvent.click(screen.getByRole('button', { name: 'Tạm ngưng' }))
    await fireEvent.click(await screen.findByRole('button', { name: 'Tạm ngưng 30 phút' }))
    expect(await screen.findByText(/Đang tạm ngưng nhận đơn đến/)).toBeTruthy()
    expect(mocks.server.api).toHaveBeenCalledWith('/api/stores/s1/pause', { method: 'POST', body: { minutes: 30 } })
    await fireEvent.click(screen.getByRole('button', { name: 'Mở lại' }))
    await waitFor(() => expect(screen.queryByText(/Đang tạm ngưng nhận đơn đến/)).toBeNull())
    expect(mocks.server.api).toHaveBeenCalledWith('/api/stores/s1/pause', { method: 'POST', body: { minutes: 0 } })
  })

  it('warns when updates stop arriving but keeps the tickets', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenPage)
    await screen.findByTestId('kitchen-ticket-A00000')
    mocks.server.api.mockRejectedValue(new Error('offline'))
    await mocks.tick?.()
    expect(await screen.findByText('Không cập nhật được, đang thử lại…')).toBeTruthy()
    expect(screen.getByTestId('kitchen-ticket-A00000')).toBeTruthy()
  })

  it('shows an error with a retry when the first load fails', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    mocks.server.api.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'))
    await renderSuspended(KitchenPage)
    const retry = await screen.findByRole('button', { name: 'Thử lại' })
    await fireEvent.click(retry)
    expect(await screen.findByTestId('kitchen-ticket-A00000')).toBeTruthy()
  })
})
