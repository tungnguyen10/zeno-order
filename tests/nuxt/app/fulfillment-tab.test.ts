import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsFulfillmentTab from '~/components/settings/FulfillmentTab.vue'
import type { StoreDetail } from '#shared/types/identity'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
mockNuxtImport('useApi', () => () => api)

const store = (overrides: Partial<StoreDetail> = {}): StoreDetail => ({
  id: 's1', orgId: 'o1', name: 'Quán', slug: 'quan', role: 'OWNER', isAcceptingOrders: true,
  dineInEnabled: true, pickupEnabled: true, deliveryEnabled: false, openingHours: null, pausedUntil: null, ...overrides,
})
const zone = (overrides = {}) => ({ id: 'z1', name: 'Quận 1', feeVnd: 15000, active: true, position: 0, wards: [], ...overrides })

beforeEach(() => {
  localStorage.clear()
  api.mockReset()
  api.mockImplementation(async (url: string) => (url.endsWith('/delivery-zones') ? { zones: [] } : {}))
})

describe('SettingsFulfillmentTab', () => {
  it('saves a toggled mode immediately and tells the parent', async () => {
    const { emitted } = await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(screen.getByRole('switch', { name: 'Giao hàng' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/fulfillment', { method: 'PATCH', body: { deliveryEnabled: true } }))
    await waitFor(() => expect(emitted().changed).toHaveLength(1))
  })

  it('reverts a switch when the server refuses', async () => {
    api.mockImplementation(async (url: string) => {
      if (url.endsWith('/delivery-zones')) return { zones: [] }
      throw { data: { code: 'VALIDATION_FAILED', message: 'Cần bật ít nhất một hình thức nhận món' } }
    })
    const { emitted } = await renderSuspended(SettingsFulfillmentTab, { props: { store: store({ pickupEnabled: false }) } })
    await fireEvent.click(screen.getByRole('switch', { name: 'Tại bàn' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Tại bàn' }).getAttribute('aria-checked')).toBe('true'))
    expect(emitted().changed).toBeUndefined()
  })

  it('keeps newer mode edits when an older parent refresh arrives, then restores a denied last mode', async () => {
    let settle!: () => void
    api.mockImplementation(async (url: string) => {
      if (url.endsWith('/delivery-zones')) return { zones: [] }
      await new Promise<void>(resolve => { settle = resolve })
      throw { data: { code: 'VALIDATION_FAILED', message: 'Cần bật ít nhất một hình thức nhận món' } }
    })
    const initial = store({ dineInEnabled: false, pickupEnabled: false, deliveryEnabled: true })
    const { rerender } = await renderSuspended(SettingsFulfillmentTab, { props: { store: initial } })
    const delivery = screen.getByRole('switch', { name: 'Giao hàng' })
    await fireEvent.click(delivery)
    await waitFor(() => expect(delivery.getAttribute('aria-checked')).toBe('false'))
    expect(delivery.hasAttribute('disabled')).toBe(true)
    await rerender({ store: store({ deliveryEnabled: false }) })
    settle()
    await waitFor(() => expect(delivery.getAttribute('aria-checked')).toBe('true'))
    await waitFor(() => expect(delivery.hasAttribute('disabled')).toBe(false))
  })

  it('warns when delivery is on without an active zone', async () => {
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store({ deliveryEnabled: true }) } })
    expect(await screen.findByText(/Chưa có khu vực giao đang bật/)).toBeTruthy()
  })

  it('does not warn once an active zone exists', async () => {
    api.mockImplementation(async (url: string) => (url.endsWith('/delivery-zones') ? { zones: [zone()] } : {}))
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store({ deliveryEnabled: true }) } })
    expect(await screen.findByDisplayValue('Quận 1')).toBeTruthy()
    expect(screen.queryByText(/Chưa có khu vực giao đang bật/)).toBeNull()
  })

  it('adds a zone from a short fee like 15k', async () => {
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'POST' ? zone() : url.endsWith('/delivery-zones') ? { zones: [] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.update(screen.getByLabelText('Tên khu vực'), 'Quận 1')
    await fireEvent.update(screen.getByLabelText('Phí giao (đ)'), '15k')
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones', { method: 'POST', body: { name: 'Quận 1', feeVnd: 15000 } }))
    expect(await screen.findByDisplayValue('Quận 1')).toBeTruthy()
  })

  it('rejects an invalid fee without posting', async () => {
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.update(screen.getByLabelText('Tên khu vực'), 'Quận 1')
    await fireEvent.update(screen.getByLabelText('Phí giao (đ)'), 'abc')
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực' }))
    expect(await screen.findByText(/Nhập phí giao hợp lệ/)).toBeTruthy()
    expect(api).not.toHaveBeenCalledWith('/api/stores/s1/delivery-zones', expect.objectContaining({ method: 'POST' }))
  })

  it('adds a zone from chosen wards with a shared fee and no typed name', async () => {
    localStorage.setItem('zeno-ward-province', '79')
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'POST'
      ? zone({ name: 'Phường Bến Thành', wards: [{ code: '26743', name: 'Phường Bến Thành' }] })
      : url.endsWith('/delivery-zones') ? { zones: [] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(await screen.findByRole('checkbox', { name: /Phường Bến Thành/ }))
    await fireEvent.update(screen.getByLabelText('Phí giao (đ)'), '15k')
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones', { method: 'POST', body: { feeVnd: 15000, wardCodes: ['26743'] } }))
  })

  it('asks for a name or a ward before adding', async () => {
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.update(screen.getByLabelText('Phí giao (đ)'), '15k')
    await fireEvent.click(screen.getByRole('button', { name: 'Thêm khu vực' }))
    expect(await screen.findByText('Nhập tên khu vực hoặc chọn phường/xã')).toBeTruthy()
    expect(api).not.toHaveBeenCalledWith('/api/stores/s1/delivery-zones', expect.objectContaining({ method: 'POST' }))
  })

  it('shows how many wards a zone covers and offers wards for legacy zones', async () => {
    api.mockImplementation(async (url: string) => (url.endsWith('/delivery-zones')
      ? { zones: [zone({ id: 'z1', name: 'Trung tâm', wards: [{ code: '26743', name: 'Phường Bến Thành' }] }), zone({ id: 'z2', name: 'Cũ', position: 1 })] }
      : {}))
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    expect(await screen.findByText(/1 phường\/xã/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sửa phường/xã' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Chọn phường/xã' })).toBeTruthy()
  })

  it('saves edited wards and regenerates an auto-generated name', async () => {
    const auto = zone({ id: 'z1', name: 'Phường Bến Thành', wards: [{ code: '26743', name: 'Phường Bến Thành' }] })
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'PATCH'
      ? zone({ id: 'z1', name: 'Phường Bến Thành, Phường Sài Gòn', wards: [{ code: '26743', name: 'Phường Bến Thành' }, { code: '26740', name: 'Phường Sài Gòn' }] })
      : url.endsWith('/delivery-zones') ? { zones: [auto] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(await screen.findByRole('button', { name: 'Sửa phường/xã' }))
    await fireEvent.click(screen.getByRole('checkbox', { name: /Phường Sài Gòn/ }))
    await fireEvent.click(screen.getByRole('button', { name: 'Lưu phường/xã' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones/z1', {
      method: 'PATCH',
      body: { wardCodes: ['26743', '26740'], name: 'Phường Bến Thành, Phường Sài Gòn' },
    }))
  })

  it('keeps a custom name when wards change', async () => {
    const custom = zone({ id: 'z1', name: 'Trung tâm', wards: [{ code: '26743', name: 'Phường Bến Thành' }] })
    api.mockImplementation(async (url: string, options?: { method?: string }) => options?.method === 'PATCH' ? custom : url.endsWith('/delivery-zones') ? { zones: [custom] } : {})
    await renderSuspended(SettingsFulfillmentTab, { props: { store: store() } })
    await fireEvent.click(await screen.findByRole('button', { name: 'Sửa phường/xã' }))
    await fireEvent.click(screen.getByRole('checkbox', { name: /Phường Sài Gòn/ }))
    await fireEvent.click(screen.getByRole('button', { name: 'Lưu phường/xã' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/stores/s1/delivery-zones/z1', { method: 'PATCH', body: { wardCodes: ['26743', '26740'] } }))
  })
})
