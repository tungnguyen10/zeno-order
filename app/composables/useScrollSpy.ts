/**
 * Danh mục đang xem theo vị trí cuộn: mục cuối cùng có đầu đã lên tới dưới thanh danh mục (`offsetPx`).
 * Khi khách bấm một danh mục, trang cuộn mượt tới đó: giữ mục đã bấm trong lúc cuộn để thanh không nhảy qua các mục ở giữa.
 */
export function useScrollSpy(ids: MaybeRefOrGetter<string[]>, { offsetPx = 96, holdMs = 900 } = {}) {
  const active = ref<string | null>(null)
  let holdUntil = 0
  let frame = 0

  function measure() {
    frame = 0
    if (Date.now() < holdUntil) return
    const list = toValue(ids)
    let current: string | null = list[0] ?? null
    for (const id of list) {
      const el = document.getElementById(id)
      if (el && el.getBoundingClientRect().top - offsetPx <= 1) current = id
    }
    // Cuộn tới cuối trang thì mục cuối là mục đang xem, dù nó ngắn không lên tới đỉnh.
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = list.at(-1) ?? current
    active.value = current
  }

  function onScroll() {
    if (!frame) frame = requestAnimationFrame(measure)
  }

  function pick(id: string) {
    active.value = id
    holdUntil = Date.now() + holdMs
  }

  onMounted(() => {
    window.addEventListener('scroll', onScroll, { passive: true })
    measure()
  })
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', onScroll)
    if (frame) cancelAnimationFrame(frame)
  })
  watch(() => toValue(ids), () => nextTick(measure))

  return { active, pick }
}
