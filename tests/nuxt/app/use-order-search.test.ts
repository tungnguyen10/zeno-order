import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useOrderSearch } from '~/composables/useOrderSearch'
import type { BoardOrder } from '#shared/types/orders'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
mockNuxtImport('useApi', () => () => api)

const order = (id: string) => ({ id, orderNumber: `261214-${id}` }) as unknown as BoardOrder

function setup(storeId = ref<string | null>('s1')) {
  const scope = effectScope()
  const search = scope.run(() => useOrderSearch(storeId))!
  return { search, storeId, stop: () => scope.stop() }
}

beforeEach(() => {
  api.mockReset()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('useOrderSearch', () => {
  it('waits for typing to pause, then searches once with the trimmed query', async () => {
    api.mockResolvedValue({ orders: [order('0042')] })
    const { search, stop } = setup()
    search.query.value = 'Hù'
    await nextTick()
    search.query.value = ' Hùng '
    await nextTick()
    expect(search.loading.value).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    expect(api).toHaveBeenCalledTimes(1)
    expect(api).toHaveBeenCalledWith('/api/stores/s1/orders/search', { query: { q: 'Hùng' } })
    expect(search.results.value.map(o => o.id)).toEqual(['0042'])
    expect(search.loading.value).toBe(false)
    stop()
  })

  it('does not call the API for a query too short to search', async () => {
    const { search, stop } = setup()
    search.query.value = '12'
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(search.active.value).toBe(true)
    expect(search.tooShort.value).toBe(true)
    expect(api).not.toHaveBeenCalled()
    stop()
  })

  it('drops a slow response for an earlier query', async () => {
    let resolveFirst!: (value: unknown) => void
    api.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ orders: [order('new')] })
    const { search, stop } = setup()
    search.query.value = 'Lan'
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    search.query.value = 'Hùng'
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    resolveFirst({ orders: [order('old')] })
    await vi.runAllTimersAsync()
    expect(search.results.value.map(o => o.id)).toEqual(['new'])
    stop()
  })

  it('shows the API error and clears results when the query is cleared', async () => {
    api.mockRejectedValueOnce({ data: { code: 'INTERNAL', message: 'Lỗi máy chủ' } })
    const { search, stop } = setup()
    search.query.value = 'Lan'
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(search.error.value).toBeTruthy()
    search.clear()
    await nextTick()
    expect(search.active.value).toBe(false)
    expect(search.error.value).toBeNull()
    expect(search.results.value).toEqual([])
    stop()
  })
})
