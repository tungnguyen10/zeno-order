import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const SOURCE = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8')
const ORIGIN = 'https://zeno.test'

interface FakeClient { url: string, focus: ReturnType<typeof vi.fn>, navigate?: ReturnType<typeof vi.fn> }

function fakeClient(url: string, opts: { navigate?: 'ok' | 'fail' | 'missing' } = {}): FakeClient {
  const client: FakeClient = { url, focus: vi.fn(async () => client) }
  if (opts.navigate !== 'missing') {
    client.navigate = vi.fn(async (to: string) => {
      if (opts.navigate === 'fail') throw new Error('cross-origin')
      client.url = to
      return client
    })
  }
  return client
}

/** Loads the real sw.js against a fake ServiceWorkerGlobalScope and returns what its listeners did. */
function loadWorker(windows: FakeClient[], hostname = 'zeno.test') {
  const listeners: Record<string, (event: unknown) => void> = {}
  const openWindow = vi.fn(async () => null)
  const self = {
    location: { hostname, origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => { listeners[type] = fn },
    clients: { matchAll: vi.fn(async () => windows), openWindow, claim: vi.fn() },
    registration: { showNotification: vi.fn(async () => undefined) },
    skipWaiting: vi.fn(),
  }
  const result = runInNewContext(`${SOURCE}\n;({ CACHE })`, { self, URL, caches: { keys: async () => [], open: async () => ({ addAll: async () => {} }) }, fetch: vi.fn(), console })
  return { self, openWindow, listeners, cache: result.CACHE as string }
}

async function click(windows: FakeClient[], data: unknown) {
  const worker = loadWorker(windows)
  const close = vi.fn()
  let pending: Promise<unknown> = Promise.resolve()
  worker.listeners.notificationclick!({ notification: { close, data }, waitUntil: (p: Promise<unknown>) => { pending = p } })
  await pending
  return { ...worker, close }
}

describe('service worker cache', () => {
  it('uses the v2 cache so installed apps pick up the new worker', () => {
    expect(loadWorker([]).cache).toBe('zeno-v2')
  })
})

describe('notificationclick', () => {
  it('closes the notification', async () => {
    expect((await click([], { url: '/app/orders' })).close).toHaveBeenCalledTimes(1)
  })

  it('opens a new window only when no board tab is open', async () => {
    const other = fakeClient(`${ORIGIN}/app/team`)
    const { openWindow } = await click([other, fakeClient(`${ORIGIN}/s/quan-a`)], { url: '/app/orders' })
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/orders`)
    expect(other.focus).not.toHaveBeenCalled()
  })

  it('focuses the open orders tab instead of opening another', async () => {
    const tab = fakeClient(`${ORIGIN}/app/orders`)
    const { openWindow } = await click([tab], { url: '/app/orders' })
    expect(tab.focus).toHaveBeenCalledTimes(1)
    expect(tab.navigate).not.toHaveBeenCalled()
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('focuses the kitchen tab and does not pull it to the orders list on a new-order push', async () => {
    const kitchen = fakeClient(`${ORIGIN}/app/kitchen`)
    const { openWindow } = await click([kitchen], { url: '/app/orders' })
    expect(kitchen.focus).toHaveBeenCalledTimes(1)
    expect(kitchen.navigate).not.toHaveBeenCalled()
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('prefers the tab already on the target page over another board tab', async () => {
    const kitchen = fakeClient(`${ORIGIN}/app/kitchen`)
    const orders = fakeClient(`${ORIGIN}/app/orders`)
    await click([kitchen, orders], { url: '/app/orders' })
    expect(orders.focus).toHaveBeenCalledTimes(1)
    expect(kitchen.focus).not.toHaveBeenCalled()
  })

  it('navigates the open tab to the exact url when the payload points somewhere else (e.g. a transfer to confirm)', async () => {
    const tab = fakeClient(`${ORIGIN}/app/orders`)
    const { openWindow } = await click([tab], { url: '/app/orders?tab=awaiting_payment' })
    expect(tab.navigate).toHaveBeenCalledWith(`${ORIGIN}/app/orders?tab=awaiting_payment`)
    expect(tab.focus).toHaveBeenCalledTimes(1)
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('navigates a board tab to a non-board target such as the team page', async () => {
    const tab = fakeClient(`${ORIGIN}/app/kitchen`)
    await click([tab], { url: '/app/team' })
    expect(tab.navigate).toHaveBeenCalledWith(`${ORIGIN}/app/team`)
  })

  it('still focuses the tab when navigate is refused or unavailable', async () => {
    const refused = fakeClient(`${ORIGIN}/app/orders`, { navigate: 'fail' })
    await click([refused], { url: '/app/orders?tab=awaiting_payment' })
    expect(refused.focus).toHaveBeenCalledTimes(1)
    const missing = fakeClient(`${ORIGIN}/app/orders`, { navigate: 'missing' })
    const { openWindow } = await click([missing], { url: '/app/orders?tab=awaiting_payment' })
    expect(missing.focus).toHaveBeenCalledTimes(1)
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('falls back to the orders page when the payload has no url', async () => {
    expect((await click([], undefined)).openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/orders`)
    expect((await click([], {})).openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/orders`)
  })

  it.each(['https://evil.example/app/orders', '//evil.example/x', 'http://[bad'])('never leaves our origin: %s', async (url) => {
    const { openWindow } = await click([], { url })
    expect(openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/orders`)
  })

  it('ignores tabs from another origin', async () => {
    const foreign = fakeClient('https://evil.example/app/orders')
    const { openWindow } = await click([foreign], { url: '/app/orders' })
    expect(foreign.focus).not.toHaveBeenCalled()
    expect(openWindow).toHaveBeenCalledTimes(1)
  })
})

describe('web app manifest shortcuts', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../../public/site.webmanifest', import.meta.url), 'utf8'))

  it('adds the kitchen, orders and call screen shortcuts, inside the app scope, with an icon', () => {
    expect(manifest.shortcuts.map((s: { url: string }) => s.url)).toEqual(['/app/kitchen', '/app/orders', '/app/call'])
    for (const shortcut of manifest.shortcuts) {
      expect(shortcut.name.length).toBeGreaterThan(0)
      expect(shortcut.icons[0].src).toBe('/icon-192.png')
    }
    expect(manifest.shortcuts[0].name).toBe('Màn hình bếp')
    expect(manifest.shortcuts[1].name).toBe('Đơn hàng')
    expect(manifest.shortcuts[2].name).toBe('Màn hình gọi số')
  })

  it('only points at icons that exist', () => {
    for (const icon of manifest.shortcuts.flatMap((s: { icons: { src: string }[] }) => s.icons)) {
      expect(() => readFileSync(new URL(`../../../public${icon.src}`, import.meta.url))).not.toThrow()
    }
  })
})
