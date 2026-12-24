import { mockNuxtImport, mountSuspended, renderSuspended } from '@nuxt/test-utils/runtime'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { StoreDetail } from '#shared/types/identity'
import { STORE_CODE_FORMAT_MESSAGE } from '#shared/store-code'
import OnboardingPage from '~/pages/onboarding.vue'
import SettingsPage from '~/pages/app/settings.vue'
import AppOrderNumber from '~/components/app/OrderNumber.vue'

const mocks = vi.hoisted(() => ({ api: vi.fn(), load: vi.fn(), toast: vi.fn(), navigate: vi.fn() }))
const activeStore = ref<{ id: string, role: string, isAcceptingOrders: boolean } | null>({ id: 's1', role: 'OWNER', isAcceptingOrders: true })
mockNuxtImport('useApi', () => () => mocks.api)
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))
mockNuxtImport('useActiveStore', () => () => ({ activeStore }))
mockNuxtImport('useMe', () => () => ({ load: mocks.load }))
mockNuxtImport('navigateTo', () => mocks.navigate)

const detail = (over: Partial<StoreDetail> = {}): StoreDetail => ({
  id: 's1', orgId: 'o1', name: 'Quán Quận 7', slug: 'quan-q7', code: null, codeLocked: false, role: 'OWNER', isAcceptingOrders: true,
  dineInEnabled: true, pickupEnabled: true, deliveryEnabled: false, openingHours: null, pausedUntil: null, ...over,
})

function serveStore(store: StoreDetail, onPatch: (body: Record<string, unknown>) => unknown = () => ({})) {
  mocks.api.mockImplementation(async (_url: string, options?: { method?: string, body?: Record<string, unknown> }) => {
    if (options?.method === 'PATCH') return onPatch(options.body!)
    return store
  })
}

const patchBodies = () => mocks.api.mock.calls.filter(([, options]) => options?.method === 'PATCH').map(([, options]) => options.body)
const codeInput = () => screen.getByTestId('store-code-input') as HTMLInputElement

beforeEach(() => {
  cleanup()
  clearNuxtData()
  vi.clearAllMocks()
  activeStore.value = { id: 's1', role: 'OWNER', isAcceptingOrders: true }
  mocks.load.mockResolvedValue({ stores: [] })
  Object.defineProperty(window, 'confirm', { value: () => true, configurable: true, writable: true })
})

describe('settings: store code', { timeout: 30_000 }, () => {
  it('nudges the owner of a store without a code, and saves a typed code normalized', async () => {
    serveStore(detail())
    await renderSuspended(SettingsPage)
    expect((await screen.findByTestId('store-code-nudge')).textContent).toContain('Nhập mã cửa hàng để số đơn có mã chi nhánh')
    expect(codeInput().value).toBe('')
    expect(codeInput().readOnly).toBe(false)

    await fireEvent.update(codeInput(), ' q7 ')
    expect(screen.getByTestId('store-code-help').textContent).toMatch(/Q7-\d{6}-0042/)
    await fireEvent.submit(document.getElementById('store-settings')!)
    await waitFor(() => expect(patchBodies()).toEqual([{ name: 'Quán Quận 7', isAcceptingOrders: true, code: 'Q7' }]))
  })

  it('does not send the code when only the name changes', async () => {
    serveStore(detail({ code: 'Q7' }))
    await renderSuspended(SettingsPage)
    await screen.findByTestId('store-code-input')
    expect(screen.queryByTestId('store-code-nudge')).toBeNull()
    await fireEvent.update(screen.getByLabelText('Tên cửa hàng'), 'Quán Q7 mới')
    // " q7 " chuẩn hóa ra đúng mã hiện tại: không tính là đổi mã.
    await fireEvent.update(codeInput(), ' q7 ')
    await fireEvent.submit(document.getElementById('store-settings')!)
    await waitFor(() => expect(patchBodies()).toEqual([{ name: 'Quán Q7 mới', isAcceptingOrders: true }]))
  })

  it('clears an unlocked code by sending null', async () => {
    serveStore(detail({ code: 'Q7' }))
    await renderSuspended(SettingsPage)
    await fireEvent.update(await screen.findByTestId('store-code-input'), '')
    await fireEvent.submit(document.getElementById('store-settings')!)
    await waitFor(() => expect(patchBodies()).toEqual([{ name: 'Quán Quận 7', isAcceptingOrders: true, code: null }]))
  })

  it('shows a locked code read-only with the reason', async () => {
    serveStore(detail({ code: 'Q7', codeLocked: true }))
    await renderSuspended(SettingsPage)
    const input = await screen.findByTestId('store-code-input') as HTMLInputElement
    expect(input.value).toBe('Q7')
    expect(input.readOnly).toBe(true)
    expect(screen.getByTestId('store-code-help').textContent).toBe('Đã có đơn mang mã này nên không đổi được mã.')
  })

  it('rejects a malformed code on the field without calling the server', async () => {
    serveStore(detail())
    await renderSuspended(SettingsPage)
    await fireEvent.update(await screen.findByTestId('store-code-input'), 'Q-7')
    await fireEvent.submit(document.getElementById('store-settings')!)
    expect(await screen.findByText(STORE_CODE_FORMAT_MESSAGE)).toBeTruthy()
    expect(patchBodies()).toEqual([])
  })

  it('puts a duplicate-code error from the server under the code field', async () => {
    const message = 'Mã này đã được dùng cho cửa hàng khác trong tổ chức'
    serveStore(detail(), () => {
      throw Object.assign(new Error('400'), { data: { code: 'VALIDATION_FAILED', message, details: [{ path: 'code', message }] } })
    })
    await renderSuspended(SettingsPage)
    await fireEvent.update(await screen.findByTestId('store-code-input'), 'Q7')
    await fireEvent.submit(document.getElementById('store-settings')!)
    expect(await screen.findByText(message)).toBeTruthy()
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it('reloads the store when the code got locked meanwhile', async () => {
    let locked = false
    mocks.api.mockImplementation(async (_url: string, options?: { method?: string }) => {
      if (options?.method === 'PATCH') {
        locked = true
        throw Object.assign(new Error('409'), { data: { code: 'STATUS_CONFLICT', message: 'Cửa hàng đã có đơn mang mã này nên không đổi được mã', details: { reason: 'STORE_CODE_LOCKED' } } })
      }
      return detail({ code: 'Q7', codeLocked: locked })
    })
    await renderSuspended(SettingsPage)
    await fireEvent.update(await screen.findByTestId('store-code-input'), 'Q8')
    await fireEvent.submit(document.getElementById('store-settings')!)
    await waitFor(() => expect(codeInput().readOnly).toBe(true))
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' })))
  })

  it('does not nudge staff', async () => {
    activeStore.value = { id: 's1', role: 'STAFF', isAcceptingOrders: true }
    serveStore(detail({ role: 'STAFF' }))
    await renderSuspended(SettingsPage)
    expect((await screen.findByTestId('store-code-input') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByTestId('store-code-nudge')).toBeNull()
  })
})

describe('onboarding: store code', { timeout: 30_000 }, () => {
  async function fillRest() {
    await fireEvent.update(screen.getByLabelText('Tên doanh nghiệp'), 'Zeno Group')
    await fireEvent.update(screen.getByLabelText('Tên cửa hàng'), 'Quán Quận 7')
  }

  it('starts empty and requires a code', async () => {
    await renderSuspended(OnboardingPage)
    expect(codeInput().value).toBe('')
    expect(codeInput().getAttribute('placeholder')).toBe('VD: Q7, HN01')
    await fillRest()
    await fireEvent.click(screen.getByRole('button', { name: 'Tạo cửa hàng' }))
    expect(await screen.findByText('Cần nhập mã cửa hàng')).toBeTruthy()
    expect(mocks.api).not.toHaveBeenCalled()
  })

  it('sends the normalized code and previews it in the help text', async () => {
    mocks.api.mockResolvedValue({})
    await renderSuspended(OnboardingPage)
    await fillRest()
    await fireEvent.update(codeInput(), ' hn01 ')
    expect(screen.getByTestId('store-code-help').textContent).toMatch(/HN01-\d{6}-0042/)
    await fireEvent.click(screen.getByRole('button', { name: 'Tạo cửa hàng' }))
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/api/organizations', {
      method: 'POST',
      body: { orgName: 'Zeno Group', storeName: 'Quán Quận 7', storeSlug: 'quan-quan-7', storeCode: 'HN01' },
    }))
  })
})

describe('AppOrderNumber', () => {
  it('allows a line break after each dash without changing the text', async () => {
    const wrapper = await mountSuspended(AppOrderNumber, { props: { value: 'HN0001-261216-0042' } })
    expect(wrapper.text()).toBe('HN0001-261216-0042')
    expect(wrapper.findAll('wbr')).toHaveLength(2)
  })

  it('renders an uncoded number the same way', async () => {
    const wrapper = await mountSuspended(AppOrderNumber, { props: { value: '261216-0042' } })
    expect(wrapper.text()).toBe('261216-0042')
    expect(wrapper.findAll('wbr')).toHaveLength(1)
  })
})
