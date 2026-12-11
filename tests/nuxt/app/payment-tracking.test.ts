import { mockNuxtImport, registerEndpoint, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { describe, expect, it, vi } from 'vitest'
import type { PaymentStatus } from '#shared/enums'
import type { PublicOrderView } from '#shared/types/order'
import OrderTracking from '~/pages/o/[token].vue'
const { polling } = vi.hoisted(() => ({ polling: { refresh: null as (() => Promise<void>) | null } }))
mockNuxtImport('useVisiblePolling', () => (refresh: () => Promise<void>) => { polling.refresh = refresh })
mockNuxtImport('useRoute', () => () => ({ params: { token: 'test-token' } }))
let currentOrder: PublicOrderView
registerEndpoint('/api/public/orders/test-token', () => currentOrder)
const reported = { calls: 0 }
registerEndpoint('/api/public/orders/test-token/transfer-reported', () => {
  reported.calls++
  currentOrder = { ...currentOrder, transferReportedAt: '2026-11-01T00:05:00Z' }
  return { reportedAt: currentOrder.transferReportedAt }
})
function order(paymentStatus: PaymentStatus): PublicOrderView {
  return { publicCode: 'ABC123', status: 'AWAITING_PAYMENT', paymentStatus, paymentMethod: 'BANK_QR', fulfillmentType: 'PICKUP', tableLabel: null, deliveryZoneName: null, deliveryWardName: null, customerName: null, phoneMasked: null, items: [], subtotalVnd: 20000, deliveryFeeVnd: 0, totalVnd: 20000, createdAt: '2026-11-01T00:00:00Z', store: { name: 'Coffee', slug: 'coffee' }, qr: null, manualConfirm: false, transferReportedAt: null }
}
describe('tracking payment status', () => {
  it('exposes loading as a named status inside the main landmark', async () => {
    await renderSuspended(OrderTracking)
    expect(screen.getByRole('main')).toBeTruthy()
    expect(screen.getByRole('status', { name: 'Đang tải đơn hàng' }).getAttribute('aria-busy')).toBe('true')
  })
  it.each(['REVIEW_REQUIRED', 'REFUND_DUE', 'REFUNDED'] as const)('does not offer another payment for %s', async (status) => {
    await renderSuspended(OrderTracking)
    currentOrder = order(status)
    await polling.refresh?.()
    expect(screen.queryByRole('button', { name: 'Tạo mã mới' })).toBeNull()
    expect(screen.getByText(/đừng chuyển lại/)).toBeTruthy()
  })
  it('lets the customer report a manual transfer and refreshes the order', async () => {
    await renderSuspended(OrderTracking)
    const qr = { bankName: 'VCB', accountNumber: '123', accountHolder: 'A', amountVnd: 20000, transferContent: 'ZOABC', imageUrl: 'https://vietqr.app/img', expiresAt: new Date(Date.now() + 600_000).toISOString() }
    currentOrder = { ...order('PENDING'), qr, manualConfirm: true }
    await polling.refresh?.()
    expect(screen.getByText('Quán sẽ xác nhận khi nhận được tiền')).toBeTruthy()
    reported.calls = 0
    await fireEvent.click(screen.getByRole('button', { name: 'Tôi đã chuyển khoản' }))
    await vi.waitFor(() => expect(screen.getByText('Đã báo quán, vui lòng chờ xác nhận')).toBeTruthy())
    expect(reported.calls).toBe(1)
  })
  it('shows payment received without a renewal button', async () => {
    await renderSuspended(OrderTracking)
    currentOrder = order('PAID')
    await polling.refresh?.()
    expect(screen.getAllByText('Đã thanh toán').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Tạo mã mới' })).toBeNull()
  })
})
