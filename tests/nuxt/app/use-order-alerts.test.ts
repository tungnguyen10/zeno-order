import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useOrderAlerts } from '~/composables/useOrderAlerts'
import type { GuestCancelNotice } from '#shared/types/orders'
const { add, play } = vi.hoisted(() => ({ add: vi.fn(), play: vi.fn() }))
mockNuxtImport('useToast', () => () => ({ add }))
vi.mock('~/utils/chime', () => ({ createChime: () => ({ play, close: vi.fn() }) }))

describe('order alerts baseline', () => {
  it('does not announce existing orders after switching stores, then announces later arrivals', async () => {
    const ids = ref<string[]>(['a'])
    const store = ref<string | null>('s1')
    const ready = ref(true)
    const wrapper = await mountSuspended(defineComponent({
      setup() { useOrderAlerts(ids, store, ready); return () => h('div') },
    }))
    ids.value = ['a']
    await nextTick()
    add.mockClear()
    store.value = 's2'
    ready.value = false
    ids.value = []
    await nextTick()
    ids.value = ['b', 'c']
    ready.value = true
    await nextTick()
    expect(add).not.toHaveBeenCalled()
    ids.value = ['b', 'c', 'd']
    await nextTick()
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Có 1 đơn mới' }))
    wrapper.unmount()
  })
})

describe('guest cancellation alerts', () => {
  const cancel = (id: string): GuestCancelNotice => ({ id, publicCode: id.toUpperCase(), at: new Date().toISOString() })

  async function mountAlerts() {
    const cancels = ref<GuestCancelNotice[]>([])
    const store = ref<string | null>('s1')
    const ready = ref(false)
    const wrapper = await mountSuspended(defineComponent({
      setup() { useOrderAlerts(ref([]), store, ready, cancels); return () => h('div') },
    }))
    add.mockClear()
    play.mockClear()
    return { cancels, store, ready, wrapper }
  }

  it('stays silent on the first load, then warns once per new cancellation with a different tone', async () => {
    const { cancels, ready, wrapper } = await mountAlerts()
    cancels.value = [cancel('a')]
    ready.value = true
    await nextTick()
    expect(add).not.toHaveBeenCalled()

    window.dispatchEvent(new Event('pointerdown'))
    cancels.value = [cancel('a'), cancel('b')]
    await nextTick()
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'warning', title: 'Đơn #B khách đã hủy' }))
    expect(play).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenCalledWith('cancel')

    // Có số gọi thì báo đúng số in trên phiếu bếp.
    cancels.value = [cancel('a'), cancel('b'), { ...cancel('c'), dailyNumber: 7 }]
    await nextTick()
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Đơn 0007 khách đã hủy' }))

    cancels.value = [cancel('a'), cancel('b')]
    await nextTick()
    expect(add).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('does not replay a cancellation that was already seen when the store is reloaded', async () => {
    const { cancels, store, ready, wrapper } = await mountAlerts()
    ready.value = true
    cancels.value = [cancel('a')]
    await nextTick()
    store.value = 's2'
    ready.value = false
    await nextTick()
    ready.value = true
    cancels.value = [cancel('c')]
    await nextTick()
    expect(add).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows the toast but plays no sound before the first user gesture', async () => {
    const { cancels, ready, wrapper } = await mountAlerts()
    ready.value = true
    await nextTick()
    cancels.value = [cancel('z')]
    await nextTick()
    expect(add).toHaveBeenCalledTimes(1)
    expect(play).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
