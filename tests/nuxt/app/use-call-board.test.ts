import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useCallBoard } from '~/composables/useCallBoard'
import type { CallBoardResponse, CallItem } from '#shared/types/orders'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
mockNuxtImport('useApi', () => () => api)

const item = (id: string, over: Partial<CallItem> = {}): CallItem => ({ id, dailyNumber: 1, readyAt: new Date().toISOString(), lastCalledAt: null, ...over })
const res = (ready: CallItem[], preparing: CallItem[] = []): CallBoardResponse => ({ preparing, ready, serverTime: new Date().toISOString() })

beforeEach(() => api.mockReset())

describe('useCallBoard', () => {
  it('loads silently, then announces numbers that become ready or are recalled', async () => {
    const onCall = vi.fn()
    const board = useCallBoard(ref('s1'), onCall)
    api.mockResolvedValueOnce(res([item('a')], [item('b')]))
    await board.refresh()
    expect(api).toHaveBeenCalledWith('/api/stores/s1/call-board')
    expect(board.ready.value.map(i => i.id)).toEqual(['a'])
    expect(board.preparing.value.map(i => i.id)).toEqual(['b'])
    expect(onCall).not.toHaveBeenCalled()

    api.mockResolvedValueOnce(res([item('b'), item('a')]))
    await board.refresh()
    expect(onCall).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'b' })])
    expect(board.highlightId.value).toBe('b')

    api.mockResolvedValueOnce(res([item('b'), item('a', { lastCalledAt: new Date().toISOString() })]))
    await board.refresh()
    expect(onCall).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'a' })])
    expect(onCall).toHaveBeenCalledTimes(2)
  })

  it('treats a store switch as a fresh load, without announcing', async () => {
    const onCall = vi.fn()
    const store = ref<string | null>('s1')
    const board = useCallBoard(store, onCall)
    api.mockResolvedValueOnce(res([item('a')]))
    await board.refresh()
    store.value = 's2'
    api.mockResolvedValueOnce(res([item('x')]))
    await board.refresh()
    expect(board.ready.value.map(i => i.id)).toEqual(['x'])
    expect(onCall).not.toHaveBeenCalled()
  })

  it('shows an error only when nothing has loaded yet, and keeps numbers on later failures', async () => {
    const board = useCallBoard(ref('s1'))
    api.mockRejectedValueOnce({ data: { code: 'INTERNAL', message: 'Lỗi' } })
    await board.refresh()
    expect(board.loadError.value).toBeTruthy()
    api.mockResolvedValueOnce(res([item('a')]))
    await board.refresh()
    expect(board.loadError.value).toBeNull()
    api.mockRejectedValueOnce(new Error('offline'))
    await board.refresh()
    expect(board.loadError.value).toBeNull()
    expect(board.ready.value.map(i => i.id)).toEqual(['a'])
  })

  it('records the server clock offset', async () => {
    const board = useCallBoard(ref('s1'))
    api.mockResolvedValueOnce({ ...res([]), serverTime: new Date(Date.now() + 60_000).toISOString() })
    await board.refresh()
    expect(board.skewMs.value).toBeGreaterThan(55_000)
  })
})
