import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useScreenWakeLock } from '~/composables/useScreenWakeLock'

const mountLock = () => mountSuspended(defineComponent({ setup() { useScreenWakeLock(); return () => h('div') } }))
const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
function fakeWakeLock() {
  const release = vi.fn().mockResolvedValue(undefined)
  const request = vi.fn().mockResolvedValue({ release })
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  return { request, release }
}

afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  Reflect.deleteProperty(navigator, 'wakeLock')
})

describe('useScreenWakeLock', () => {
  it('asks to keep the screen on when mounted and lets go when unmounted', async () => {
    const lock = fakeWakeLock()
    const wrapper = await mountLock()
    await vi.waitFor(() => expect(lock.request).toHaveBeenCalledWith('screen'))
    wrapper.unmount()
    await vi.waitFor(() => expect(lock.release).toHaveBeenCalledTimes(1))
  })

  it('asks again when the tab comes back, because the browser drops the lock while hidden', async () => {
    const lock = fakeWakeLock()
    const wrapper = await mountLock()
    await vi.waitFor(() => expect(lock.request).toHaveBeenCalledTimes(1))
    setVisibility('hidden')
    expect(lock.request).toHaveBeenCalledTimes(1)
    setVisibility('visible')
    await vi.waitFor(() => expect(lock.request).toHaveBeenCalledTimes(2))
    wrapper.unmount()
  })

  it('does nothing and does not throw without Wake Lock support', async () => {
    const wrapper = await mountLock()
    setVisibility('hidden')
    setVisibility('visible')
    expect(() => wrapper.unmount()).not.toThrow()
  })

  it('ignores a refusal from the browser', async () => {
    Object.defineProperty(navigator, 'wakeLock', { value: { request: vi.fn().mockRejectedValue(new DOMException('low battery', 'NotAllowedError')) }, configurable: true })
    const wrapper = await mountLock()
    await Promise.resolve()
    expect(() => wrapper.unmount()).not.toThrow()
  })

  it('releases a lock that arrives after the page was already left', async () => {
    const release = vi.fn().mockResolvedValue(undefined)
    let resolve!: (value: { release: typeof release }) => void
    Object.defineProperty(navigator, 'wakeLock', { value: { request: vi.fn(() => new Promise((yes) => { resolve = yes })) }, configurable: true })
    const wrapper = await mountLock()
    wrapper.unmount()
    resolve({ release })
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
  })
})
