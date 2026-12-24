import { mockNuxtImport, registerEndpoint, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { setResponseStatus } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GuestCancelResponse, PublicOrderView } from '#shared/types/order'
import { takePendingReorder } from '~/utils/pending-reorder'
import OrderTracking from '~/pages/o/[token].vue'

const mocks = vi.hoisted(() => ({
  refresh: null as (() => Promise<void>) | null,
  navigate: vi.fn(),
  toast: vi.fn(),
  cancelBodies: [] as unknown[],
  loads: 0,
  cancel: { status: 200, body: null as unknown },
}))
mockNuxtImport('useVisiblePolling', () => (refresh: () => Promise<void>) => { mocks.refresh = refresh })
mockNuxtImport('useRoute', () => () => ({ params: { token: 'test-token' } }))
mockNuxtImport('navigateTo', () => mocks.navigate)
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))

let current: PublicOrderView
registerEndpoint('/api/public/orders/test-token', () => { mocks.loads++; return current })
registerEndpoint('/api/public/orders/test-token/cancel', {
  method: 'POST',
  handler: async (event) => {
    const { readBody } = await import('h3')
    mocks.cancelBodies.push(await readBody(event))
    setResponseStatus(event, mocks.cancel.status)
    return mocks.cancel.body
  },
})

const global = { stubs: { ZSheet: { props: ['open', 'title', 'description'], template: '<div v-if="open" role="dialog" :aria-label="title"><p>{{ description }}</p><slot /><slot name="footer" /></div>' } } }

const view = (over: Partial<PublicOrderView> = {}): PublicOrderView => ({
  publicCode: 'ABC123', orderNumber: '261214-0042', dailyNumber: 42, status: 'NEW', paymentStatus: 'UNPAID', paymentMethod: 'PAY_ON_RECEIPT', fulfillmentType: 'DINE_IN', tableLabel: 'Bàn 1',
  deliveryZoneName: null, deliveryWardName: null, customerName: null, phoneMasked: null, items: [], subtotalVnd: 20000, deliveryFeeVnd: 0, totalVnd: 20000,
  createdAt: '2026-11-01T00:00:00Z', store: { name: 'Coffee', slug: 'coffee' }, qr: null, canGuestCancel: true, timeline: [], cupsDone: 0, cupsTotal: 1, ...over,
})
const recent = { token: 'test-token', publicCode: 'ABC123', storeSlug: 'coffee', storeName: 'Coffee', totalVnd: 20000, createdAt: new Date().toISOString(), items: [], tableToken: 'tbl_A-1' }
const reorder: GuestCancelResponse = {
  publicCode: 'ABC123', storeSlug: 'coffee',
  reorder: [{ productId: 'p1', name: 'Cà phê', optionValueIds: ['v1'], quantity: 2, note: 'ít đá' }],
}

async function open(order: PublicOrderView) {
  current = order
  await renderSuspended(OrderTracking, { global })
  await mocks.refresh?.()
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  clearNuxtState()
  Object.assign(mocks, { cancelBodies: [], loads: 0, cancel: { status: 200, body: reorder } })
  mocks.navigate.mockReset()
  mocks.toast.mockReset()
})

describe('guest edit / cancel on the tracking page', () => {
  it('offers neither button once the kitchen has started or money was recorded', async () => {
    await open(view({ canGuestCancel: false, status: 'PREPARING' }))
    expect(screen.queryByRole('button', { name: 'Sửa đơn' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hủy đơn' })).toBeNull()
  })

  it('asks for confirmation first and sends nothing when the guest keeps the order', async () => {
    await open(view())
    expect(screen.queryByRole('dialog')).toBeNull()
    await fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }))
    expect(screen.getByRole('dialog', { name: 'Hủy đơn 0042?' })).toBeTruthy()
    expect(screen.getByText('Bếp chưa làm món của đơn này.')).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Giữ đơn' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.cancelBodies).toEqual([])
  })

  it('cancels with the status the guest saw, then thanks them and reloads the order', async () => {
    await open(view({ status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING', paymentMethod: 'BANK_QR' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }))
    expect(screen.getByText(/Nếu bạn đã chuyển khoản, đừng hủy/)).toBeTruthy()
    const loadsBefore = mocks.loads
    await fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hủy' }))
    await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'success', title: 'Đã hủy đơn 0042' })))
    expect(mocks.cancelBodies).toEqual([{ expectedStatus: 'AWAITING_PAYMENT', intent: 'CANCEL' }])
    expect(mocks.loads).toBeGreaterThan(loadsBefore)
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('edit cancels, hands the lines to the menu and returns to the same table', async () => {
    localStorage.setItem('zeno:orders', JSON.stringify([recent]))
    await open(view())
    await fireEvent.click(screen.getByRole('button', { name: 'Sửa đơn' }))
    expect(screen.getByRole('dialog', { name: 'Sửa đơn 0042?' })).toBeTruthy()
    await fireEvent.click(screen.getByRole('button', { name: 'Hủy và sửa đơn' }))
    await vi.waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/s/coffee?t=tbl_A-1'))
    expect(mocks.cancelBodies).toEqual([{ expectedStatus: 'NEW', intent: 'EDIT' }])
    expect(takePendingReorder(sessionStorage, 'coffee')).toEqual(reorder.reorder)
  })

  it('edit without a saved table token goes back to the plain menu', async () => {
    await open(view({ fulfillmentType: 'PICKUP', tableLabel: null }))
    await fireEvent.click(screen.getByRole('button', { name: 'Sửa đơn' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Hủy và sửa đơn' }))
    await vi.waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/s/coffee'))
  })

  it('tells the guest when the kitchen just started, closes the sheet and reloads without navigating', async () => {
    mocks.cancel = { status: 409, body: { code: 'STATUS_CONFLICT', message: 'Quán vừa bắt đầu làm món, vui lòng báo nhân viên' } }
    await open(view())
    const loadsBefore = mocks.loads
    await fireEvent.click(screen.getByRole('button', { name: 'Sửa đơn' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Hủy và sửa đơn' }))
    await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning', title: 'Quán vừa bắt đầu làm món, vui lòng báo nhân viên' })))
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(takePendingReorder(sessionStorage, 'coffee')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.loads).toBeGreaterThan(loadsBefore)
  })

  it('"Gọi thêm món" keeps the table for a dine-in guest', async () => {
    localStorage.setItem('zeno:orders', JSON.stringify([recent]))
    await open(view({ canGuestCancel: false }))
    expect(screen.getByRole('link', { name: /Gọi thêm món/ }).getAttribute('href')).toBe('/s/coffee?t=tbl_A-1')
  })
})
