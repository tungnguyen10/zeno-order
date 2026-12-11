import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { screen } from '@testing-library/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentTab from '~/components/settings/PaymentTab.vue'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
mockNuxtImport('useApi', () => () => api)

const account = { id: 'a1', bankCode: 'ACB', bankName: 'ACB', accountNumber: '1122334455', vaNumber: null, accountHolder: 'NGUYEN VAN B', qrCheckedAt: '2026-11-01T05:00:00.000Z', verifiedAt: null, linkedIntegrationId: 'i1' }
const integration = {
  id: 'i1', name: 'SePay', environment: 'live', status: 'TESTING', hasSecret: true, hasApiToken: false, secretUpdatedAt: '2026-11-01T05:00:00.000Z',
  lastValidWebhookAt: null as string | null, updatedAt: '2026-11-01T05:00:00.000Z', webhookUrl: 'https://zeno.example/api/webhooks/sepay/key', accountIds: ['a1'],
}

function serve(current: typeof integration) {
  api.mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (typeof path !== 'string') return {}
    if (path.endsWith('/payment-accounts')) return { account, manualTransferEnabled: true }
    if (path.endsWith('/sepay-integrations')) return { integrations: [current] }
    if (path.endsWith('/activate') && opts?.method === 'POST') return { ...current, status: 'ACTIVE' }
    throw new Error(`unexpected ${opts?.method ?? 'GET'} ${path}`)
  })
}

beforeEach(() => api.mockReset())
afterEach(() => vi.useRealTimers())

describe('PaymentTab automation', () => {
  it('turns bank transfer on by itself once the first valid webhook has arrived', async () => {
    serve({ ...integration, lastValidWebhookAt: '2026-11-01T05:10:00.000Z' })
    await renderSuspended(PaymentTab, { props: { storeId: 's1', orgId: 'o1' } })
    await flushPromises()
    expect(api).toHaveBeenCalledWith('/api/organizations/o1/sepay-integrations/i1/activate', { method: 'POST' })
  })

  it('keeps polling while it waits for the first webhook, and activates when it lands', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    serve(integration)
    await renderSuspended(PaymentTab, { props: { storeId: 's1', orgId: 'o1' } })
    await flushPromises()
    expect(screen.getAllByText('Chờ giao dịch đầu tiên từ SePay').length).toBeGreaterThan(0)
    expect(api).not.toHaveBeenCalledWith(expect.stringContaining('/activate'), expect.anything())

    serve({ ...integration, lastValidWebhookAt: '2026-11-01T05:10:00.000Z' })
    await vi.advanceTimersByTimeAsync(5000)
    await flushPromises()
    expect(api).toHaveBeenCalledWith('/api/organizations/o1/sepay-integrations/i1/activate', { method: 'POST' })
  })

  it('shows the manual status strip when no SePay is active', async () => {
    serve({ ...integration, hasSecret: false, status: 'DRAFT' })
    await renderSuspended(PaymentTab, { props: { storeId: 's1', orgId: 'o1' } })
    await flushPromises()
    expect(screen.getByText('Đang nhận chuyển khoản · xác nhận tay')).toBeTruthy()
  })

  it('does not poll when nothing is being waited for', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    serve({ ...integration, status: 'ACTIVE', lastValidWebhookAt: '2026-11-01T05:10:00.000Z' })
    await renderSuspended(PaymentTab, { props: { storeId: 's1', orgId: 'o1' } })
    await flushPromises()
    const before = api.mock.calls.length
    await vi.advanceTimersByTimeAsync(20000)
    expect(api.mock.calls.length).toBe(before)
  })
})
