import { mockNuxtImport, renderSuspended } from '@nuxt/test-utils/runtime'
import { screen, waitFor } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { CallBoardResponse, CallItem } from '#shared/types/orders'
import CallPage from '~/pages/app/call.vue'

const mocks = vi.hoisted(() => ({ api: vi.fn(), tick: null as null | (() => unknown), play: vi.fn() }))
const activeStore = ref<{ id: string, role: string } | null>({ id: 's1', role: 'STAFF' })
mockNuxtImport('useApi', () => () => mocks.api)
mockNuxtImport('useActiveStore', () => () => ({ activeStore }))
mockNuxtImport('useVisiblePolling', () => (task: () => unknown, opts: { intervalMs: number }) => { if (opts.intervalMs === 3000) mocks.tick = task })
mockNuxtImport('useScreenWakeLock', () => () => undefined)
vi.mock('~/utils/chime', () => ({ createChime: () => ({ unlock: vi.fn(), play: mocks.play, close: vi.fn() }) }))

const item = (id: string, n: number, over: Partial<CallItem> = {}): CallItem => ({ id, dailyNumber: n, readyAt: new Date().toISOString(), lastCalledAt: null, ...over })
const res = (ready: CallItem[], preparing: CallItem[] = []): CallBoardResponse => ({ preparing, ready, serverTime: new Date().toISOString() })

beforeEach(() => {
  clearNuxtState('zeno:focus-mode')
  localStorage.clear()
  mocks.api.mockReset()
  mocks.play.mockReset()
})

describe('call page', () => {
  it('shows "Mời nhận món" before "Đang làm", with no action on any number', async () => {
    mocks.api.mockResolvedValue(res([item('a', 42)], [item('b', 43, { readyAt: null })]))
    await renderSuspended(CallPage)
    await screen.findByTestId('call-ready-0042')
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent?.replace(/\s+/g, ' ').trim())
    expect(headings).toEqual(['Mời nhận món (1)', 'Đang làm (1)'])
    expect(screen.getByTestId('call-preparing-0043')).toBeTruthy()
    const labels = screen.getAllByRole('button').map(b => b.textContent?.trim())
    expect(labels.every(label => /Chuông|Đọc số|màn hình/.test(label ?? ''))).toBe(true)
  })

  it('shows an empty state when there is nothing to call', async () => {
    mocks.api.mockResolvedValue(res([]))
    await renderSuspended(CallPage)
    expect(await screen.findByText('Chưa có số nào')).toBeTruthy()
  })

  it('rings once a number becomes ready, but only after the bell is switched on', async () => {
    localStorage.setItem('zeno:call-sound', 'on')
    mocks.api.mockResolvedValueOnce(res([item('a', 42)]))
    await renderSuspended(CallPage)
    await screen.findByTestId('call-ready-0042')
    expect(mocks.play).not.toHaveBeenCalled()

    mocks.api.mockResolvedValueOnce(res([item('b', 44), item('a', 42)]))
    await mocks.tick!()
    await waitFor(() => expect(mocks.play).toHaveBeenCalledWith('ready'))
    expect(screen.getByTestId('call-ready-0044')).toBeTruthy()
  })
})
