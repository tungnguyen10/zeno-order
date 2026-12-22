import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor, within } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { BoardOrder } from '#shared/types/orders'
import { withCups } from '../../support/board-fixtures'
import KitchenPage from '~/pages/app/kitchen/index.vue'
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
  it('shows one h1, the total to make, and each order in the lane of its step, longest wait first', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2), order('b', 'PREPARING', 11), order('c', 'NEW', 6), order('d', 'READY', 20)])
    await renderSuspended(KitchenPage)
    expect(screen.getByRole('heading', { level: 1, name: 'Bếp' })).toBeTruthy()
    const waiting = await screen.findByTestId('kitchen-lane-waiting')
    const ids = (lane: HTMLElement) => within(lane).queryAllByTestId(/^kitchen-(ticket|done)-/).map(t => t.getAttribute('data-testid'))
    expect(ids(waiting)).toEqual(['kitchen-ticket-C00000', 'kitchen-ticket-A00000'])
    expect(ids(screen.getByTestId('kitchen-lane-doing'))).toEqual(['kitchen-ticket-B00000'])
    expect(ids(screen.getByTestId('kitchen-lane-done'))).toEqual(['kitchen-done-D00000'])
    expect(screen.getByTestId('kitchen-ticket-B00000').getAttribute('data-wait')).toBe('late')
    // Each lane says its name and its count, not only a colour.
    for (const [lane, name, count] of [['waiting', 'Chờ làm', '2'], ['doing', 'Đang làm', '1'], ['done', 'Xong', '1']] as const) {
      expect(within(screen.getByTestId(`kitchen-lane-${lane}`)).getByRole('heading', { level: 2, name }).textContent).toContain(name)
      expect(screen.getByTestId(`kitchen-lane-${lane}-count`).textContent?.trim()).toBe(count)
    }
    // "Cần làm" counts only what is still to make: not the done order.
    expect(screen.getByText('6 phần')).toBeTruthy()
  })

  it('folds orders done more than 15 minutes ago under a button in the "Xong" lane', async () => {
    const readyAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    mocks.server = fakeBoardServer([
      order('d', 'READY', 30, { readyAt: readyAgo(3) }),
      order('e', 'READY', 40, { readyAt: readyAgo(20) }),
      order('f', 'DELIVERING', 50, { readyAt: readyAgo(25) }),
    ])
    await renderSuspended(KitchenPage)
    const lane = await screen.findByTestId('kitchen-lane-done')
    const ids = () => within(lane).queryAllByTestId(/^kitchen-done-[A-Z]/).map(t => t.getAttribute('data-testid'))
    expect(ids()).toEqual(['kitchen-done-D00000'])
    expect(within(lane).getByTestId('done-ago').textContent).toBe('Xong 3 phút trước')
    // The lane still counts every order waiting to be handed over.
    expect(screen.getByTestId('kitchen-lane-done-count').textContent?.trim()).toBe('3')
    const more = within(lane).getByTestId('kitchen-done-older')
    expect(more.textContent).toContain('2 đơn xong hơn 15 phút, chưa giao')
    await fireEvent.click(more)
    expect(ids()).toEqual(['kitchen-done-F00000', 'kitchen-done-E00000', 'kitchen-done-D00000'])
    expect(more.getAttribute('aria-expanded')).toBe('true')
  })

  it('switches between full and compact tickets and remembers the choice on this device', async () => {
    localStorage.removeItem('zeno:kitchen-density')
    clearNuxtState('kitchen-density')
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenPage)
    const ticket = await screen.findByTestId('kitchen-ticket-A00000')
    expect(ticket.getAttribute('data-density')).toBe('full')
    const toggle = screen.getByTestId('kitchen-density')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await fireEvent.click(toggle)
    expect(screen.getByTestId('kitchen-ticket-A00000').getAttribute('data-density')).toBe('compact')
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(localStorage.getItem('zeno:kitchen-density')).toBe('compact')
    await fireEvent.click(toggle)
    expect(localStorage.getItem('zeno:kitchen-density')).toBe('full')
  })

  it('on a phone shows one lane at a time, picked with tabs that carry the counts', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2), order('b', 'PREPARING', 11)])
    await renderSuspended(KitchenPage)
    await screen.findByTestId('kitchen-ticket-A00000')
    const hiddenOnPhone = (lane: string) => screen.getByTestId(`kitchen-lane-${lane}`).className.includes('@max-[499px]:hidden')
    expect(screen.getByRole('tab', { name: 'Chờ làm (1)' }).getAttribute('aria-selected')).toBe('true')
    expect([hiddenOnPhone('waiting'), hiddenOnPhone('doing'), hiddenOnPhone('done')]).toEqual([false, true, true])
    await fireEvent.mouseDown(screen.getByRole('tab', { name: 'Đang làm (1)' }))
    await waitFor(() => expect(hiddenOnPhone('doing')).toBe(false))
    expect(hiddenOnPhone('waiting')).toBe(true)
    expect(screen.getByRole('tab', { name: 'Xong (0)' })).toBeTruthy()
  })

  it('opens on the first lane that has orders', async () => {
    mocks.server = fakeBoardServer([order('b', 'PREPARING', 11), order('d', 'READY', 20)])
    await renderSuspended(KitchenPage)
    await screen.findByTestId('kitchen-ticket-B00000')
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Đang làm (1)' }).getAttribute('aria-selected')).toBe('true'))
  })

  it('shows the empty state only when no lane has anything', async () => {
    mocks.server = fakeBoardServer([])
    await renderSuspended(KitchenPage)
    expect(await screen.findByText('Bếp đang trống')).toBeTruthy()
  })

  it('keeps the lanes when only done orders are left, so staff still see what waits for hand-over', async () => {
    mocks.server = fakeBoardServer([order('d', 'READY', 30)])
    await renderSuspended(KitchenPage)
    expect(await screen.findByTestId('kitchen-done-D00000')).toBeTruthy()
    expect(screen.getByText('Chưa có đơn mới.')).toBeTruthy()
    expect(screen.getByText('Chưa có đơn đang làm.')).toBeTruthy()
    expect(screen.queryByText('Bếp đang trống')).toBeNull()
  })

  it('calls a done pick-up order again from the "Xong" lane', async () => {
    mocks.server = fakeBoardServer([order('d', 'READY', 30, { fulfillmentType: 'PICKUP', tableName: null })])
    await renderSuspended(KitchenPage)
    await fireEvent.click(await screen.findByRole('button', { name: 'Gọi lại số 0042' }))
    await waitFor(() => expect(mocks.server!.calls).toEqual(['d']))
  })

  it('moves a ticket from lane to lane as staff tap: start, then finish', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenPage)
    await fireEvent.click(await screen.findByRole('button', { name: 'Bắt đầu làm' }))
    await waitFor(() => expect(within(screen.getByTestId('kitchen-lane-doing')).getByTestId('kitchen-ticket-A00000')).toBeTruthy())
    expect(within(screen.getByTestId('kitchen-lane-waiting')).queryByTestId('kitchen-ticket-A00000')).toBeNull()
    // On a phone the tab follows the card, where its cups are ticked next.
    expect(screen.getByRole('tab', { name: /^Đang làm/ }).getAttribute('aria-selected')).toBe('true')
    expect(mocks.server.patches).toEqual([{ id: 'a', body: { expectedStatus: 'NEW', nextStatus: 'PREPARING' } }])
    await fireEvent.click(screen.getByRole('button', { name: 'Xong cả đơn' }))
    await waitFor(() => expect(within(screen.getByTestId('kitchen-lane-done')).getByTestId('kitchen-done-A00000')).toBeTruthy())
    expect(screen.queryByTestId('kitchen-ticket-A00000')).toBeNull()
  })

  it('ticks cups one by one once started: progress and "Cần làm" follow, and the last cup finishes the order', async () => {
    mocks.server = fakeBoardServer([order('a', 'NEW', 2)])
    await renderSuspended(KitchenPage)
    // Waiting: the dishes and the cup count, no boxes yet.
    expect(await screen.findByText('2 ly')).toBeTruthy()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    await fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu làm' }))
    expect(await screen.findByText('0/2 ly xong')).toBeTruthy()
    expect(screen.getByText('2 phần')).toBeTruthy()

    await fireEvent.click(screen.getByRole('checkbox', { name: 'Ly 0042-1, Trà đào, chưa xong' }))
    await waitFor(() => expect(screen.getByText('1/2 ly xong')).toBeTruthy())
    expect(screen.getByRole('checkbox', { name: 'Ly 0042-1, Trà đào, đã xong' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('1 phần')).toBeTruthy()

    await fireEvent.click(screen.getByRole('checkbox', { name: 'Ly 0042-2, Trà đào, chưa xong' }))
    await waitFor(() => expect(within(screen.getByTestId('kitchen-lane-done')).getByTestId('kitchen-done-A00000')).toBeTruthy())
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
