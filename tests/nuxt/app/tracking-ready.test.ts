import { mockNuxtImport, registerEndpoint, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicOrderView } from '#shared/types/order'
import OrderTracking from '~/pages/o/[token].vue'

const mocks = vi.hoisted(() => ({
  refresh: null as (() => Promise<void>) | null,
  chime: { unlock: vi.fn(), play: vi.fn(), close: vi.fn() },
}))
mockNuxtImport('useVisiblePolling', () => (refresh: () => Promise<void>) => { mocks.refresh = refresh })
mockNuxtImport('useRoute', () => () => ({ params: { token: 'ready-token' } }))
vi.mock('~/utils/chime', () => ({ createChime: () => mocks.chime }))

let current: PublicOrderView
registerEndpoint('/api/public/orders/ready-token', () => current)

const view = (over: Partial<PublicOrderView> = {}): PublicOrderView => ({
  publicCode: 'ABC123', orderNumber: '261214-0042', dailyNumber: 42, status: 'NEW', paymentStatus: 'UNPAID', paymentMethod: 'PAY_ON_RECEIPT', fulfillmentType: 'PICKUP', tableLabel: null,
  deliveryZoneName: null, deliveryWardName: null, customerName: null, phoneMasked: null, items: [], subtotalVnd: 20000, deliveryFeeVnd: 0, totalVnd: 20000,
  createdAt: '2026-11-01T00:00:00Z', store: { name: 'Coffee', slug: 'coffee' }, qr: null, canGuestCancel: false, timeline: [], cupsDone: 0, cupsTotal: 1, ...over,
})

const mounted: (() => void)[] = []
async function open(order: PublicOrderView) {
  current = order
  const rendered = await renderSuspended(OrderTracking)
  mounted.push(rendered.unmount)
  await mocks.refresh?.()
  return rendered
}
const title = () => document.title.replace(/ — ZENO$/, '')
async function poll(order: PublicOrderView) {
  current = order
  await mocks.refresh?.()
  await nextTick()
}

const vibrate = vi.fn()
beforeEach(() => {
  localStorage.clear()
  clearNuxtState()
  mocks.chime.unlock.mockReset(); mocks.chime.play.mockReset(); mocks.chime.close.mockReset()
  vibrate.mockReset()
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
})
afterEach(() => {
  // Pages left mounted would keep their window listeners and hear the next test's events.
  for (const unmount of mounted.splice(0)) unmount()
  Reflect.deleteProperty(navigator, 'vibrate')
})

describe('guest "món đã xong" alert on the tracking page', () => {
  it('shows nothing special while the order is still being made', async () => {
    await open(view({ status: 'PREPARING' }))
    expect(screen.queryByTestId('ready-banner')).toBeNull()
    await vi.waitFor(() => expect(title()).toBe('Theo dõi đơn hàng'))
  })

  it('shows a big banner, vibrates and chimes once when the order turns READY while the page is open', async () => {
    await open(view({ status: 'NEW' }))
    await poll(view({ status: 'PREPARING' }))
    expect(mocks.chime.play).not.toHaveBeenCalled()
    await poll(view({ status: 'READY' }))
    const banner = screen.getByTestId('ready-banner')
    expect(banner.textContent).toContain('Món của bạn đã xong!')
    expect(banner.textContent).toContain('Mời bạn ra quầy nhận món')
    expect(banner.textContent).toContain('Số của bạn: 0042')
    expect(vibrate).toHaveBeenCalledWith([200, 100, 200])
    expect(mocks.chime.play).toHaveBeenCalledWith('ready')
    expect(mocks.chime.play).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(title()).toBe('🔔 0042 đã xong'))
  })

  it('does not ring again on later polls while it stays READY', async () => {
    await open(view({ status: 'PREPARING' }))
    await poll(view({ status: 'READY' }))
    await poll(view({ status: 'READY' }))
    await poll(view({ status: 'READY' }))
    expect(mocks.chime.play).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('shows the banner but stays silent when the guest opens the link after it was already READY', async () => {
    await open(view({ status: 'READY' }))
    expect(screen.getByTestId('ready-banner')).toBeTruthy()
    expect(mocks.chime.play).not.toHaveBeenCalled()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('removes the banner and restores the title once the order is completed', async () => {
    await open(view({ status: 'PREPARING' }))
    await poll(view({ status: 'READY' }))
    await poll(view({ status: 'COMPLETED', paymentStatus: 'PAID' }))
    expect(screen.queryByTestId('ready-banner')).toBeNull()
    await vi.waitFor(() => expect(title()).toBe('Theo dõi đơn hàng'))
    expect(mocks.chime.play).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['PICKUP', 'Mời bạn ra quầy nhận món'],
    ['DINE_IN', 'Nhân viên đang mang món ra bàn'],
    ['DELIVERY', 'Món đã xong, đang chờ giao'],
  ] as const)('%s tells the guest what happens next', async (fulfillmentType, message) => {
    await open(view({ status: 'READY', fulfillmentType }))
    expect(screen.getByTestId('ready-banner').textContent).toContain(message)
  })

  it('does not alert for a cancelled order', async () => {
    await open(view({ status: 'NEW' }))
    await poll(view({ status: 'CANCELLED' }))
    expect(screen.queryByTestId('ready-banner')).toBeNull()
    expect(mocks.chime.play).not.toHaveBeenCalled()
  })

  it('still chimes on devices without vibration (iOS)', async () => {
    Reflect.deleteProperty(navigator, 'vibrate')
    await open(view({ status: 'PREPARING' }))
    await poll(view({ status: 'READY' }))
    expect(mocks.chime.play).toHaveBeenCalledWith('ready')
  })

  it('unlocks sound on the first touch only, and releases audio when leaving', async () => {
    const { unmount } = await open(view({ status: 'PREPARING' }))
    expect(mocks.chime.unlock).not.toHaveBeenCalled()
    await fireEvent.pointerDown(document.body)
    await fireEvent.pointerDown(document.body)
    await fireEvent.keyDown(document.body, { key: 'a' })
    expect(mocks.chime.unlock).toHaveBeenCalledTimes(1)
    unmount()
    expect(mocks.chime.close).toHaveBeenCalled()
  })
})
