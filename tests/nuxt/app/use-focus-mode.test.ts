import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useFocusMode, useFocusModeScope } from '~/composables/useFocusMode'

let fullscreen: Element | null
const request = vi.fn()
const leave = vi.fn()

beforeEach(() => {
  clearNuxtState('zeno:focus-mode')
  fullscreen = null
  request.mockReset().mockImplementation(async () => { fullscreen = document.documentElement })
  leave.mockReset().mockImplementation(async () => { fullscreen = null })
  Object.defineProperty(document, 'fullscreenElement', { get: () => fullscreen, configurable: true })
  document.documentElement.requestFullscreen = request
  document.exitFullscreen = leave
})
afterEach(() => {
  Reflect.deleteProperty(document, 'fullscreenElement')
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
})

async function mountScope() {
  let focus!: ReturnType<typeof useFocusModeScope>
  const wrapper = await mountSuspended(defineComponent({ setup() { focus = useFocusModeScope(); return () => h('div') } }))
  return { focus, wrapper }
}

describe('useFocusMode', () => {
  it('turns focus on and asks the browser for full screen, then leaves both', async () => {
    const { focus, wrapper } = await mountScope()
    await focus.enter()
    expect(focus.active.value).toBe(true)
    expect(request).toHaveBeenCalledTimes(1)
    await focus.exit()
    expect(focus.active.value).toBe(false)
    expect(leave).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('toggles', async () => {
    const { focus, wrapper } = await mountScope()
    await focus.toggle()
    expect(focus.active.value).toBe(true)
    await focus.toggle()
    expect(focus.active.value).toBe(false)
    wrapper.unmount()
  })

  it('still hides the navigation when the browser has no full screen or refuses it', async () => {
    const { focus, wrapper } = await mountScope()
    document.documentElement.requestFullscreen = undefined as never
    await focus.enter()
    expect(focus.active.value).toBe(true)
    await focus.exit()

    request.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
    document.documentElement.requestFullscreen = request
    await focus.enter()
    expect(focus.active.value).toBe(true)
    wrapper.unmount()
  })

  it('does not call exitFullscreen when the browser was never in full screen', async () => {
    const { focus, wrapper } = await mountScope()
    document.documentElement.requestFullscreen = undefined as never
    await focus.enter()
    await focus.exit()
    expect(leave).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('follows the browser out of full screen (Esc or swipe), so the navigation comes back', async () => {
    const { focus, wrapper } = await mountScope()
    await focus.enter()
    fullscreen = null
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(focus.active.value).toBe(false)
    wrapper.unmount()
  })

  it('ignores a full screen change while focus is off', async () => {
    const { focus, wrapper } = await mountScope()
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(focus.active.value).toBe(false)
    wrapper.unmount()
  })

  it('gives the navigation back when the page is left', async () => {
    const { focus, wrapper } = await mountScope()
    await focus.enter()
    wrapper.unmount()
    await vi.waitFor(() => expect(focus.active.value).toBe(false))
    expect(leave).toHaveBeenCalled()
  })

  it('shares one state between the page that switches it and the layout that reads it', async () => {
    const { focus, wrapper } = await mountScope()
    let reader!: ReturnType<typeof useFocusMode>
    await mountSuspended(defineComponent({ setup() { reader = useFocusMode(); return () => h('div') } }))
    await focus.enter()
    expect(reader.active.value).toBe(true)
    wrapper.unmount()
  })
})
