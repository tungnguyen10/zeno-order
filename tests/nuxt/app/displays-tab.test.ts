import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { fireEvent, screen, waitFor, within } from '@testing-library/vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreDetail } from '#shared/types/identity'
import SettingsDisplaysTab from '~/components/settings/DisplaysTab.vue'

const mocks = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn() }))
mockNuxtImport('useApi', () => () => mocks.api)
mockNuxtImport('useToast', () => () => ({ add: mocks.toast }))

const store = { id: 's1', orgId: 'org1', name: 'Mây', slug: 'may', role: 'OWNER' } as unknown as StoreDetail
const existing = { id: 'd1', kind: 'KITCHEN', name: 'TV bếp', createdAt: '2026-12-20T03:00:00Z', lastSeenAt: null }

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  mounted.splice(0).forEach(view => view.unmount())
  vi.unstubAllGlobals()
})
beforeEach(() => {
  mocks.api.mockReset()
  mocks.toast.mockReset()
})

describe('SettingsDisplaysTab', () => {
  it('creates a menu-board link and shows it once with its QR', async () => {
    mocks.api.mockImplementation((url: string, opts?: { method?: string, body?: unknown }) => {
      if (opts?.method === 'POST') return Promise.resolve({ id: 'd2', kind: 'MENU', name: 'TV bảng món cho khách', createdAt: '2026-12-22T03:00:00Z', lastSeenAt: null, url: `https://zeno.test/tv/${'m'.repeat(43)}` })
      return Promise.resolve([existing])
    })
    mounted.push(await renderSuspended(SettingsDisplaysTab, { props: { store } }))
    const list = await screen.findByTestId('display-links')
    expect(within(list).getByText('TV bếp')).toBeTruthy()
    expect(list.textContent).toContain('Chưa có TV nào mở')

    await fireEvent.click(screen.getByTestId('create-display-MENU'))
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/api/stores/s1/displays', { method: 'POST', body: { kind: 'MENU' } }))
    expect(await screen.findByDisplayValue(`https://zeno.test/tv/${'m'.repeat(43)}`)).toBeTruthy()
    expect(within(screen.getByTestId('display-links')).getByText('TV bảng món cho khách')).toBeTruthy()
  })

  it('revokes a link after confirmation', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    mocks.api.mockImplementation((_url: string, opts?: { method?: string }) => Promise.resolve(opts?.method === 'POST' ? { id: 'd1', revoked: true } : [existing]))
    mounted.push(await renderSuspended(SettingsDisplaysTab, { props: { store } }))
    await fireEvent.click(await screen.findByRole('button', { name: 'Thu hồi TV bếp' }))
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/api/stores/s1/displays/d1/revoke', { method: 'POST' }))
    await waitFor(() => expect(screen.queryByTestId('display-links')).toBeNull())
  })
})
