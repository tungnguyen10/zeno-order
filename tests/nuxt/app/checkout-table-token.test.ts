import { mockNuxtImport, registerEndpoint, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import CheckoutSheet from '~/components/order/CheckoutSheet.vue'

const { cart, recentAdd, navigate } = vi.hoisted(() => ({ cart: { value: null as unknown }, recentAdd: vi.fn(), navigate: vi.fn() }))
registerEndpoint('/api/public/stores/coffee/orders', { method: 'POST', handler: () => ({ guestToken: 'guest-token', publicCode: 'ABC123', orderNumber: '261215-0042', dailyNumber: 42, totalVnd: 20000 }) })
mockNuxtImport('useCart', () => () => cart.value)
mockNuxtImport('useRecentOrders', () => () => ({ add: recentAdd }))
mockNuxtImport('navigateTo', () => navigate)
const global = { stubs: { ZSheet: { template: '<div><slot /><slot name="footer" /></div>' } } }
const props = { open: true, slug: 'coffee', storeName: 'Coffee', acceptingOrders: true, dineInEnabled: true, pickupEnabled: true, deliveryEnabled: false, deliveryZones: [], tableToken: 'table-token', tableLabel: 'Bàn 1' }

beforeEach(() => {
  recentAdd.mockReset()
  navigate.mockReset()
  cart.value = { ready: ref(true), lines: ref([{ lineId: 'line', productId: 'bb035d85-268e-444f-8997-cf0b45ccfacc', optionValueIds: [], name: 'Coffee', optionLabels: [], unitPriceVnd: 20000, quantity: 1, note: '' }]), subtotalVnd: ref(20000), hasStale: ref(false), customer: ref({ name: '', phone: '', address: '' }), note: ref(''), deliveryZoneId: ref(null), deliveryWardCode: ref(null), fulfillmentType: ref('PICKUP'), updateForm: vi.fn(), ensureIdempotencyKey: () => '5a96d200-999f-49d4-bb34-d6867f307b3e', clearAfterSuccess: vi.fn() }
})

async function placeOrder(extra: Record<string, unknown> = {}) {
  await renderSuspended(CheckoutSheet, { props: { ...props, ...extra }, global })
  await fireEvent.update(screen.getByLabelText('Tên của bạn'), 'Khách')
  await fireEvent.update(screen.getByLabelText('Số điện thoại'), '0912345678')
  await fireEvent.click(screen.getByRole('button', { name: /Đặt món/ }))
  await vi.waitFor(() => expect(recentAdd).toHaveBeenCalled(), { timeout: 3000 })
  return recentAdd.mock.calls[0]![0]
}

describe('checkout remembers the table for "Sửa đơn" / "Đặt thêm món"', () => {
  it('stores the table token with an order placed at the table, and the lines to re-order', async () => {
    const saved = await placeOrder()
    expect(saved).toMatchObject({
      token: 'guest-token',
      orderNumber: '261215-0042',
      storeSlug: 'coffee',
      tableToken: 'table-token',
      items: [{ productId: 'bb035d85-268e-444f-8997-cf0b45ccfacc', quantity: 1, optionValueIds: [], note: '' }],
    })
    expect(navigate).toHaveBeenCalledWith('/o/guest-token')
  })

  it('stores no table token for an order that is not at a table', async () => {
    const saved = await placeOrder({ tableToken: null, tableLabel: null })
    expect(saved).not.toHaveProperty('tableToken')
  })

  it('tells the guest the shop keeps the phone number and history, and that it is optional at the table', async () => {
    await renderSuspended(CheckoutSheet, { props, global })
    const phone = screen.getByLabelText('Số điện thoại')
    const notice = 'Quán lưu SĐT và lịch sử đơn để phục vụ bạn tốt hơn lần sau, chỉ dùng trong quán.'
    expect(document.body.textContent).toContain(`Tuỳ chọn, để quán nhớ bạn lần sau. ${notice}`)
    const describedBy = phone.getAttribute('aria-describedby') ?? ''
    expect(describedBy.split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ')).toContain(notice)
  })

  it('shows only the data notice for a pickup order', async () => {
    await renderSuspended(CheckoutSheet, { props: { ...props, tableToken: null, tableLabel: null }, global })
    expect(screen.getByRole('radio', { name: 'Mang đi' }).getAttribute('aria-checked')).toBe('true')
    expect(document.body.textContent).toContain('Quán lưu SĐT và lịch sử đơn để phục vụ bạn tốt hơn lần sau, chỉ dùng trong quán.')
    expect(document.body.textContent).not.toContain('Tuỳ chọn, để quán nhớ bạn lần sau.')
  })
})

