import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useStorePause } from '~/composables/useStorePause'

const { api, toast } = vi.hoisted(() => ({ api: vi.fn(), toast: vi.fn() }))
mockNuxtImport('useApi', () => () => api)
mockNuxtImport('useToast', () => () => ({ add: toast }))

beforeEach(() => { api.mockReset(); toast.mockReset() })

describe('useStorePause', () => {
  it('reads the current pause from the store', async () => {
    api.mockResolvedValueOnce({ id: 's1', pausedUntil: '2026-12-11T08:00:00.000Z' })
    const pause = useStorePause(ref('s1'))
    await pause.load()
    expect(api).toHaveBeenCalledWith('/api/stores/s1')
    expect(pause.pausedUntil.value).toBe('2026-12-11T08:00:00.000Z')
  })

  it('keeps the last known state when a refresh fails', async () => {
    api.mockResolvedValueOnce({ pausedUntil: '2026-12-11T08:00:00.000Z' }).mockRejectedValueOnce(new Error('offline'))
    const pause = useStorePause(ref('s1'))
    await pause.load()
    await pause.load()
    expect(pause.pausedUntil.value).toBe('2026-12-11T08:00:00.000Z')
  })

  it.each([[30, 'Đã tạm ngưng nhận đơn 30 phút'], [60, 'Đã tạm ngưng nhận đơn 1 giờ'], [0, 'Đã mở lại nhận đơn']] as const)('%i minutes posts the choice and says so', async (minutes, title) => {
    api.mockResolvedValueOnce({ pausedUntil: minutes ? '2026-12-11T08:00:00.000Z' : null })
    const pause = useStorePause(ref('s1'))
    expect(await pause.pause(minutes)).toBe(true)
    expect(api).toHaveBeenCalledWith('/api/stores/s1/pause', { method: 'POST', body: { minutes } })
    expect(pause.pausedUntil.value).toBe(minutes ? '2026-12-11T08:00:00.000Z' : null)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'success', title }))
  })

  it('leaves the state alone and says why when the server refuses', async () => {
    api.mockResolvedValueOnce({ pausedUntil: '2026-12-11T08:00:00.000Z' })
    const pause = useStorePause(ref('s1'))
    await pause.load()
    api.mockRejectedValueOnce(Object.assign(new Error('x'), { data: { code: 'FORBIDDEN', message: 'Không có quyền' } }))
    expect(await pause.pause(0)).toBe(false)
    expect(pause.pausedUntil.value).toBe('2026-12-11T08:00:00.000Z')
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ color: 'error', title: 'Không có quyền' }))
    expect(pause.saving.value).toBe(false)
  })

  it('ignores a second tap while the first is in flight', async () => {
    let finish!: (value: unknown) => void
    api.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const pause = useStorePause(ref('s1'))
    const first = pause.pause(30)
    expect(await pause.pause(60)).toBe(false)
    finish({ pausedUntil: null })
    await first
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('does nothing without a store', async () => {
    const pause = useStorePause(ref(null))
    await pause.load()
    expect(await pause.pause(30)).toBe(false)
    expect(api).not.toHaveBeenCalled()
  })

  it('drops a late answer for the store that was just left', async () => {
    let late!: (value: unknown) => void
    api.mockReturnValueOnce(new Promise((resolve) => { late = resolve })).mockResolvedValueOnce({ pausedUntil: null })
    const store = ref<string | null>('s1')
    const pause = useStorePause(store)
    const slow = pause.load()
    store.value = 's2'
    await pause.load()
    late({ pausedUntil: '2026-12-11T08:00:00.000Z' })
    await slow
    expect(pause.pausedUntil.value).toBeNull()
  })
})
