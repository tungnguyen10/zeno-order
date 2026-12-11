interface WakeLockSentinelLike { release: () => Promise<void> }

/** Giữ màn hình bếp luôn sáng. Trình duyệt không hỗ trợ hoặc từ chối thì bỏ qua êm. */
export function useScreenWakeLock() {
  let sentinel: WakeLockSentinelLike | null = null
  let active = false

  async function acquire() {
    if (!active || sentinel || document.visibilityState !== 'visible') return
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock
    if (!wakeLock) return
    try {
      const lock = await wakeLock.request('screen')
      if (!active) {
        await lock.release().catch(() => undefined)
        return
      }
      sentinel = lock
    }
    catch {
      // Pin yếu hoặc trình duyệt từ chối: màn hình tự tắt như bình thường.
    }
  }

  // Trình duyệt tự nhả khóa khi tab bị ẩn, nên phải xin lại khi tab hiện lại.
  function onVisibility() {
    sentinel = null
    void acquire()
  }

  onMounted(() => {
    active = true
    document.addEventListener('visibilitychange', onVisibility)
    void acquire()
  })
  onBeforeUnmount(() => {
    active = false
    document.removeEventListener('visibilitychange', onVisibility)
    const held = sentinel
    sentinel = null
    void held?.release().catch(() => undefined)
  })
}
