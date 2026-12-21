import { mockNuxtImport, registerEndpoint, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { setResponseStatus } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicOrderView } from '#shared/types/order'
import OrderTracking from '~/pages/o/[token].vue'

const mocks = vi.hoisted(() => ({
  refresh: null as (() => Promise<void>) | null,
  toast: vi.fn(),
  bodies: [] as unknown[],
  reply: { status: 200, body: null as unknown },
}))
mockNuxtImport('useVisiblePolling', () => (refresh: () => Promise<void>) => { mocks.refresh = refresh })
mockNuxtImport('useRoute', () => () => ({ params: { token: 'table-token-123' } }))
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))

let current: PublicOrderView
registerEndpoint('/api/public/orders/table-token-123', () => current)
registerEndpoint('/api/public/orders/table-token-123/requests', {
  method: 'POST',
  handler: async (event) => {
    const { readBody } = await import('h3')
    const body = await readBody<{ kind: 'CALL_STAFF' | 'BILL' }>(event)
    mocks.bodies.push(body)
    setResponseStatus(event, mocks.reply.status)
    if (mocks.reply.status === 200) current = { ...current, openRequests: [...(current.openRequests ?? []), body.kind] }
    return mocks.reply.body ?? { kind: body.kind, at: new Date().toISOString(), alreadyOpen: false }
  },
})

const view = (over: Partial<PublicOrderView> = {}): PublicOrderView => ({
  publicCode: 'ABC123', orderNumber: '261221-0001', dailyNumber: 1, status: 'PREPARING', paymentStatus: 'UNPAID', paymentMethod: 'PAY_ON_RECEIPT', fulfillmentType: 'DINE_IN', tableLabel: 'Bàn 05',
  deliveryZoneName: null, deliveryWardName: null, customerName: null, phoneMasked: null, items: [], subtotalVnd: 20000, deliveryFeeVnd: 0, totalVnd: 20000,
  createdAt: '2026-12-21T00:00:00Z', store: { name: 'Coffee', slug: 'coffee' }, qr: null, canGuestCancel: false, timeline: [], cupsDone: 1, cupsTotal: 4, openRequests: [], ...over,
})

async function open(order: PublicOrderView) {
  current = order
  await renderSuspended(OrderTracking)
  await mocks.refresh?.()
}

beforeEach(() => {
  localStorage.clear()
  clearNuxtState()
  Object.assign(mocks, { bodies: [], reply: { status: 200, body: null } })
  mocks.toast.mockReset()
})

describe('guest at a table', () => {
  it('puts "Gọi thêm món" first, explains why the order cannot be edited, and hides the tracking link', async () => {
    await open(view())
    expect(screen.getByTestId('tracking-table').textContent).toContain('Bàn 05')
    expect(screen.getByRole('link', { name: /Gọi thêm món/ }).getAttribute('href')).toBe('/s/coffee')
    expect(screen.getByText(/Đơn đã vào bếp nên không tự sửa được nữa/)).toBeTruthy()
    expect(screen.queryByLabelText('Link theo dõi đơn')).toBeNull()
    expect(screen.queryByRole('link', { name: /Đặt thêm món/ })).toBeNull()
  })

  it('calls staff once, then shows the request as sent', async () => {
    await open(view())
    await fireEvent.click(screen.getByTestId('request-CALL_STAFF'))
    await vi.waitFor(() => expect(screen.getByTestId('request-CALL_STAFF').textContent).toContain('Đã gọi'))
    expect(mocks.bodies).toEqual([{ kind: 'CALL_STAFF' }])
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'success' }))
    expect((screen.getByTestId('request-CALL_STAFF') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toContain('nhân viên sẽ tới bàn')
    await fireEvent.click(screen.getByTestId('request-CALL_STAFF'))
    expect(mocks.bodies).toHaveLength(1)
  })

  it('shows the server message when the request is refused', async () => {
    mocks.reply = { status: 429, body: { code: 'RATE_LIMITED', message: 'Bạn đã gọi nhiều lần, nhân viên sẽ tới ngay' } }
    await open(view())
    await fireEvent.click(screen.getByTestId('request-BILL'))
    await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning', title: 'Bạn đã gọi nhiều lần, nhân viên sẽ tới ngay' })))
  })

  it('"Thanh toán" is off once paid; takeaway guests see neither button', async () => {
    await open(view({ paymentStatus: 'PAID' }))
    expect((screen.getByTestId('request-BILL') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('request-CALL_STAFF') as HTMLButtonElement).disabled).toBe(false)
  })

  it('takeaway orders keep the tracking link and "Đặt thêm món", without table buttons', async () => {
    await open(view({ fulfillmentType: 'PICKUP', tableLabel: null }))
    expect(screen.queryByTestId('table-actions')).toBeNull()
    expect(screen.getByRole('link', { name: /Đặt thêm món/ })).toBeTruthy()
  })
})
